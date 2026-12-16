// F1c2: codec settings and colour from the sample entry. Each configuration
// box is built byte by byte with its fields worked out in the comments, and
// read into the codec string and description a browser decoder takes; each
// refusal has its break. The fixtures' settings are checked against FFmpeg's
// own (its extradata) in mp4.test.ts; here their codec strings are worked out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bytesSource, readMp4, type Mp4Track } from "../src/mp4/index.ts";
import { audioSpecificConfig } from "../src/mp4/codec.ts";
import { VideoError, type VideoErrorCode } from "../src/errors.ts";
import { ascLc, AVCC, be, bits, box, buildMp4, cc, concat, descriptor, esds, full, u16, u32, u8, zeros, type TrackSpec } from "./mp4-build.ts";

const fixtures = fileURLToPath(new URL("./fixtures/", import.meta.url));
const fixture = async (name: string) => (await readMp4(bytesSource(readFileSync(join(fixtures, name))))).tracks;
const track = async (over: Partial<TrackSpec>): Promise<Mp4Track> =>
  (await readMp4(bytesSource(buildMp4({ tracks: [{ stts: [[1, 100]], sizes: [4], stsc: [[1, 1, 1]], ...over }] })))).tracks[0];
const video = (codec: string, ...config: Uint8Array[]) => track({ codec, config });
const audio = (codec: string, config: Uint8Array[], over: Partial<TrackSpec> = {}) => track({ handler: "soun", codec, config, ...over });
const hex = (b: Uint8Array | null) => (b ? Buffer.from(b).toString("hex") : null);

async function refuses(run: Promise<unknown>, code: VideoErrorCode, message?: string | RegExp): Promise<void> {
  await assert.rejects(run, (e: unknown) => {
    assert.ok(e instanceof VideoError, String(e));
    assert.equal(e.code, code, e.message);
    if (typeof message === "string") assert.equal(e.message, message);
    else if (message) assert.match(e.message, message);
    return true;
  });
}

// ---------------------------------------------------------------- H.264

test("avcC: avc1.PPCCLL from the profile, compatibility and level bytes; the description is the avcC body", async () => {
  // AVCC (mp4-build.ts): 01 42 c0 1e ff e1 0004 6742c01e 01 0002 68ce. Profile 0x42 (66, Baseline), constraint
  // byte 0xc0, level 0x1e (30, level 3.0): "avc1.42c01e".
  const t = await video("avc1", AVCC);
  assert.deepEqual(t.decoder, { codec: "avc1.42c01e", description: AVCC.subarray(8) });
  // avc3 keeps its parameter sets in the stream: the prefix changes, and no SPS in the record is allowed.
  const bare = box("avcC", Uint8Array.from([1, 0x64, 0, 0x1f, 0xff, 0xe0, 0]));
  assert.equal((await video("avc3", bare)).decoder!.codec, "avc3.64001f");
  // The fixtures, worked out from their avcC bytes 01 64 00 0a: High (100 = 0x64), level 1.0 (0x0a).
  for (const name of ["h264-bframes-aac.mp4", "h264-frag-aac.mp4", "h264-colr-full.mp4"]) assert.equal((await fixture(name))[0].decoder!.codec, "avc1.64000a", name);
});

test("break: H.264 settings missing, of another version, without an SPS, or cut short", async () => {
  await refuses(video("avc1"), "mp4-codec-config", `Track 1's sample entry is H.264 but has no "avcC" box, so a decoder can't be set up for it.`);
  await refuses(video("avc1", box("avcC", Uint8Array.from([2, 0x42, 0xc0, 0x1e, 0xff, 0xe0, 0]))), "mp4-codec-config", "The H.264 settings (avcC) are version 2; only version 1 exists.");
  await refuses(video("avc1", box("avcC", Uint8Array.from([1, 0x42, 0xc0, 0x1e, 0xff, 0xe0, 0]))), "mp4-codec-config", "The H.264 settings (avcC) hold no sequence parameter set, which avc1 needs.");
  // The SPS says 4 bytes and 3 follow; then a missing PPS count; then a PPS cut short.
  await refuses(video("avc1", box("avcC", Uint8Array.from([1, 0x42, 0xc0, 0x1e, 0xff, 0xe1, 0, 4, 0x67, 0x42, 0xc0]))), "mp4-box-short", /"avcC" box .* needs 4 more bytes/);
  await refuses(video("avc1", box("avcC", Uint8Array.from([1, 0x42, 0xc0, 0x1e, 0xff, 0xe1, 0, 1, 0x67]))), "mp4-box-short", /needs 1 more bytes/);
  await refuses(video("avc3", box("avcC", Uint8Array.from([1, 0x42, 0xc0, 0x1e, 0xff, 0xe0, 1, 0, 2, 0x68]))), "mp4-box-short", /needs 2 more bytes/);
  await refuses(video("avc1", box("avcC", Uint8Array.from([1, 0x42, 0xc0]))), "mp4-box-short");
  // Two avcC boxes.
  await refuses(video("avc1", AVCC, AVCC), "mp4-box-duplicate", `Track 1's sample entry has 2 "avcC" boxes where there should be one.`);
});

// ---------------------------------------------------------------- HEVC

/** An hvcC with no parameter set arrays: version 1, the profile byte, compatibility, 6 constraint bytes, level, 9 more bytes, 0 arrays. */
const hvcC = (first: number, compatibility: number, constraints: number[], level: number, arrays: Uint8Array = u8(0)) =>
  box("hvcC", u8(1), u8(first), u32(compatibility), Uint8Array.from(constraints), u8(level), Uint8Array.from([0xf0, 0, 0xfc, 0xfd, 0xf8, 0xf8, 0, 0, 0x0f]), arrays);

test("hvcC: hvc1.[space]profile.[reversed compatibility].[tier]level.[constraints], as ISO/IEC 14496-15 Annex E", async () => {
  // Annex E's own example: Main (profile 1, space 0), compatibility flags 1 and 2 set (flag j is bit 31 − j of
  // the field, so 0x60000000; reversed, bits 1 and 2: 6), tier Main (L), level 93 (3.1), constraint bytes
  // B0 00 00 00 00 00 (the zeros left out): "hev1.1.6.L93.B0".
  const main = hvcC(0x01, 0x60000000, [0xb0, 0, 0, 0, 0, 0], 93);
  assert.deepEqual((await video("hev1", main)).decoder, { codec: "hev1.1.6.L93.B0", description: main.subarray(8) });
  // Space 1 (A), tier High, profile 4 with only flag 4 (bit 27: 0x08000000; reversed 0x10), level 120,
  // constraints B0 23 then zeros, a zero in the middle kept: B0 00 23 → "B0.0.23".
  assert.equal((await video("hvc1", hvcC(0x40 | 0x20 | 4, 0x08000000, [0xb0, 0x00, 0x23, 0, 0, 0], 120))).decoder!.codec, "hvc1.A4.10.H120.B0.0.23");
  // Space 2 (B).
  assert.equal((await video("hvc1", hvcC(0x80 | 1, 0x40000000, [0, 0, 0, 0, 0, 0], 60))).decoder!.codec, "hvc1.B1.2.L60");
  // Space 3 (C), every flag set (FFFFFFFF reversed is itself), no constraint bits at all: the last part is gone.
  assert.equal((await video("hvc1", hvcC(0xc0 | 2, 0xffffffff, [0, 0, 0, 0, 0, 0], 0))).decoder!.codec, "hvc1.C2.FFFFFFFF.L0");
  // A parameter set array: type 0x20 (VPS), 1 unit of 3 bytes.
  assert.equal((await video("hvc1", hvcC(1, 0x60000000, [0x90, 0, 0, 0, 0, 0], 30, concat(u8(1), u8(0x20), u16(1), u16(3), Uint8Array.from([0x40, 1, 0x0c]))))).decoder!.codec, "hvc1.1.6.L30.90");
  // The fixture, from its hvcC: 01 01 60000000 900000000000 1e: Main, flags 1 and 2, level 30, constraint 0x90.
  assert.equal((await fixture("hevc-opus.mp4"))[0].decoder!.codec, "hvc1.1.6.L30.90");
});

test("break: HEVC settings missing, of another version, or with arrays cut short", async () => {
  await refuses(video("hvc1"), "mp4-codec-config", /is HEVC but has no "hvcC" box/);
  const v0 = hvcC(1, 0, [0, 0, 0, 0, 0, 0], 30);
  v0[8] = 0;
  await refuses(video("hvc1", v0), "mp4-codec-config", "The HEVC settings (hvcC) are version 0; only version 1 exists.");
  await refuses(video("hvc1", hvcC(1, 0, [0, 0, 0, 0, 0, 0], 30, concat(u8(1), u8(0x20), u16(1), u16(3), u8(0x40)))), "mp4-box-short", /needs 3 more bytes/);
  await refuses(video("hvc1", hvcC(1, 0, [0, 0, 0, 0, 0, 0], 30, concat(u8(2), u8(0x20), u16(0)))), "mp4-box-short");
  await refuses(video("hvc1", hvcC(1, 0, [0, 0, 0, 0, 0, 0], 30, zeros(0))), "mp4-box-short");
});

// ---------------------------------------------------------------- VP9, AV1

const vpcC = (version: number, profile: number, level: number, depth: number, chroma: number, full: boolean, cp: number, tc: number, mc: number) =>
  box("vpcC", u8(version), zeros(3), u8(profile), u8(level), u8((depth << 4) | (chroma << 1) | (full ? 1 : 0)), u8(cp), u8(tc), u8(mc), u16(0));

test("vpcC: vp09.PP.LL.DD, the long form when chroma or colour differ from the defaults; colour from vpcC", async () => {
  // Defaults (4:2:0 colocated = 1, BT.709 = 1 for each, video range): the short form.
  const t = await video("vp09", vpcC(1, 2, 31, 10, 1, false, 1, 1, 1));
  assert.deepEqual(t.decoder, { codec: "vp09.02.31.10", description: null });
  assert.deepEqual(t.colour, { primaries: 1, transfer: 1, matrix: 1, fullRange: false });
  // Any one different: all five follow. BT.2020 PQ (9, 16, 9), full range, 4:4:4 (3).
  assert.equal((await video("vp09", vpcC(1, 1, 40, 8, 3, true, 9, 16, 9))).decoder!.codec, "vp09.01.40.08.03.09.16.09.01");
  for (const [chroma, cp, tc, mc, full] of [[0, 1, 1, 1, false], [1, 2, 1, 1, false], [1, 1, 2, 1, false], [1, 1, 1, 2, false], [1, 1, 1, 1, true]] as const) {
    assert.equal((await video("vp09", vpcC(1, 0, 10, 8, chroma, full, cp, tc, mc))).decoder!.codec.split(".").length, 9, `${chroma} ${cp} ${tc} ${mc} ${full}`);
  }
  // The fixture: 01000000 00 0a 82 02 02 02 0000: profile 0, level 10, 8 bits, 4:2:0 colocated (1), video range,
  // colour unspecified (2): not the defaults, so the long form.
  const vp = (await fixture("vp9.mp4"))[0];
  assert.deepEqual(vp.decoder, { codec: "vp09.00.10.08.01.02.02.02.00", description: null });
  assert.deepEqual(vp.colour, { primaries: 2, transfer: 2, matrix: 2, fullRange: false });
  // VP8 in MP4.
  assert.deepEqual((await video("vp08", vpcC(1, 0, 0, 8, 1, false, 1, 1, 1))).decoder, { codec: "vp8", description: null });
});

test("break: VP9 settings missing, of the early draft version, or with a bit depth or chroma that doesn't exist", async () => {
  await refuses(video("vp09"), "mp4-codec-config", /is VP9 but has no "vpcC" box/);
  await refuses(video("vp08"), "mp4-codec-config", /is VP8 but has no "vpcC" box/);
  await refuses(video("vp09", vpcC(0, 0, 10, 8, 1, false, 1, 1, 1)), "mp4-codec-config", "The VP9 settings (vpcC) are version 0, an early draft; only version 1 is read.");
  for (const depth of [0, 9, 11, 13]) await refuses(video("vp09", vpcC(1, 0, 10, depth, 1, false, 1, 1, 1)), "mp4-codec-config", `The VP9 settings (vpcC) give a bit depth of ${depth}; only 8, 10 and 12 exist.`);
  await read3(12);
  await refuses(video("vp08", vpcC(1, 0, 10, 8, 4, false, 1, 1, 1)), "mp4-codec-config", "The VP8 settings (vpcC) give chroma subsampling 4; only 0 to 3 exist.");
  await refuses(video("vp09", vpcC(1, 0, 10, 8, 7, false, 1, 1, 1)), "mp4-codec-config", "The VP9 settings (vpcC) give chroma subsampling 7; only 0 to 3 exist.");
  await refuses(video("vp08", vpcC(0, 0, 10, 8, 1, false, 1, 1, 1)), "mp4-codec-config", "The VP8 settings (vpcC) are version 0, an early draft; only version 1 is read.");
  await refuses(video("vp08", vpcC(1, 0, 10, 9, 1, false, 1, 1, 1)), "mp4-codec-config", "The VP8 settings (vpcC) give a bit depth of 9; only 8, 10 and 12 exist.");
  // codecInitializationDataSize past the box.
  const long = vpcC(1, 0, 10, 8, 1, false, 1, 1, 1);
  long[long.length - 1] = 5;
  await refuses(video("vp09", long), "mp4-box-short");
});
async function read3(depth: number) {
  assert.equal((await video("vp09", vpcC(1, 2, 10, depth, 3, false, 1, 1, 1))).decoder!.codec, `vp09.02.10.${depth}.03.01.01.01.00`);
}

const av1C = (second: number, third: number) => box("av1C", u8(0x81), u8(second), u8(third), u8(0), Uint8Array.from([0x0a, 0x0b, 0, 0, 0, 2, 0xaf, 0xff, 0x9b, 0x5f, 0x30, 8]));

test("av1C: av01.P.LLT.DD from the profile, level, tier and bit depth; the description is the av1C body", async () => {
  // Byte 2 = profile (3 bits) and level (5): 0x08 = profile 0, level 8. Byte 3 = tier, high bit depth,
  // twelve bit, mono, subsampling x, y, position (2): 0x0c = 4:2:0, 8 bits, tier Main.
  const plain = av1C(0x08, 0x0c);
  assert.deepEqual((await video("av01", plain)).decoder, { codec: "av01.0.08M.08", description: plain.subarray(8) });
  // Profile 2 (0x40 | level 13 = 0x4d), tier High, high bit depth and twelve bit: 12 bits.
  assert.equal((await video("av01", av1C(0x4d, 0x80 | 0x40 | 0x20))).decoder!.codec, "av01.2.13H.12");
  // Profile 2, high bit depth without twelve: 10. Profile 0 with high bit depth: 10 (twelve bit only counts in profile 2).
  assert.equal((await video("av01", av1C(0x40, 0x40))).decoder!.codec, "av01.2.00M.10");
  assert.equal((await video("av01", av1C(0x1f, 0x40 | 0x20))).decoder!.codec, "av01.0.31M.10");
  assert.equal((await video("av01", av1C(0x20 | 5, 0))).decoder!.codec, "av01.1.05M.08");
  // The fixture: 81 00 0c 00: profile 0, level 0, Main, 8 bits.
  assert.equal((await fixture("av1.mp4"))[0].decoder!.codec, "av01.0.00M.08");
});

test("break: AV1 settings missing, without their marker and version, or cut short", async () => {
  await refuses(video("av01"), "mp4-codec-config", /is AV1 but has no "av1C" box/);
  await refuses(video("av01", box("av1C", Uint8Array.from([0x01, 0, 0x0c, 0]))), "mp4-codec-config", "The AV1 settings (av1C) start with 1, not the marker and version 1 (129).");
  await refuses(video("av01", box("av1C", Uint8Array.from([0x82, 0, 0x0c, 0]))), "mp4-codec-config", /start with 130/);
  await refuses(video("av01", box("av1C", Uint8Array.from([0x81, 0, 0x0c]))), "mp4-box-short");
});

// ---------------------------------------------------------------- AAC

test("AudioSpecificConfig, hand-worked: object type, rate and channels as a decoder gives them", () => {
  // AAC-LC, 44.1 kHz, stereo: 00010 (2) 0100 (index 4: 44100) 0010 (2) 000 = 0x12 0x10.
  assert.deepEqual(audioSpecificConfig(Uint8Array.from([0x12, 0x10])), { objectType: 2, sampleRate: 44100, channels: 2 });
  // The rate written out: index 15, then 24 bits of 50000.
  assert.deepEqual(audioSpecificConfig(bits([5, 2], [4, 15], [24, 50000], [4, 1], [3, 0])), { objectType: 2, sampleRate: 50000, channels: 1 });
  // Escaped object type: 31 then 6 bits; 32 + 4 = 36 (ALS), not a GA type, channels from the config.
  assert.deepEqual(audioSpecificConfig(bits([5, 31], [6, 4], [4, 3], [4, 2])), { objectType: 36, sampleRate: 48000, channels: 2 });
  // Explicit HE-AAC: 00101 (5) 0110 (24000) 0010 (2) 0011 (output 48000) 00010 (core LC) 000:
  // 25 bits, 0010 1011 0001 0001 1000 1000 0 (padded) = 2b 11 88 00, the usual HE-AAC config.
  // The decoder gives 48 kHz; the codec string is mp4a.40.5.
  assert.deepEqual(audioSpecificConfig(Uint8Array.from([0x2b, 0x11, 0x88, 0x00])), { objectType: 5, sampleRate: 48000, channels: 2 });
  assert.throws(() => audioSpecificConfig(Uint8Array.from([0x2b, 0x11, 0x88])), /cut short/);
  // HE-AAC v2 (29): one coded channel, parametric stereo makes two.
  assert.deepEqual(audioSpecificConfig(bits([5, 29], [4, 6], [4, 1], [4, 3], [5, 2], [3, 0])), { objectType: 29, sampleRate: 48000, channels: 2 });
  // Backward-compatible signalling after LC's config: sync 0x2b7, type 5, SBR present, output index 3 (48000)...
  const sbr: [number, number][] = [[5, 2], [4, 6], [4, 1], [3, 0], [11, 0x2b7], [5, 5], [1, 1], [4, 3]];
  assert.deepEqual(audioSpecificConfig(bits(...sbr)), { objectType: 2, sampleRate: 48000, channels: 1 });
  // ...then sync 0x548 and PS present: stereo.
  assert.deepEqual(audioSpecificConfig(bits(...sbr, [11, 0x548], [1, 1])), { objectType: 2, sampleRate: 48000, channels: 2 });
  assert.deepEqual(audioSpecificConfig(bits(...sbr, [11, 0x548], [1, 0])), { objectType: 2, sampleRate: 48000, channels: 1 });
  // SBR present = 0 (as FFmpeg's own encoder writes it: 11 88 56 e5 00): the core rate stands.
  assert.deepEqual(audioSpecificConfig(Uint8Array.from([0x11, 0x88, 0x56, 0xe5, 0x00])), { objectType: 2, sampleRate: 48000, channels: 1 });
  // Fewer than 16 bits left: no sync extension is looked for.
  assert.deepEqual(audioSpecificConfig(bits([5, 2], [4, 6], [4, 1], [3, 0], [11, 0x2b7])), { objectType: 2, sampleRate: 24000, channels: 1 });
  // Channel configurations past 6: 7 is 8 channels (7.1), 11 is 7, 12 is 8, 13 is 24, 14 is 8.
  for (const [config, channels] of [[7, 8], [11, 7], [12, 8], [13, 24], [14, 8]]) assert.equal(audioSpecificConfig(bits([5, 2], [4, 3], [4, config], [3, 0])).channels, channels);
  // Channel configuration 0: a program config element. One front stereo pair (cpe 1), one front single, one LFE:
  // tag, object type, index, front 2, side 0, back 0, lfe 1, assoc 0, cc 0, no mixdowns, elements, lfe tag. 2 + 1 + 1 = 4.
  const pce: [number, number][] = [[4, 0], [2, 1], [4, 3], [4, 2], [4, 0], [4, 0], [2, 1], [3, 0], [4, 0], [1, 0], [1, 0], [1, 0], [1, 1], [4, 0], [1, 0], [4, 1], [4, 0]];
  assert.equal(audioSpecificConfig(bits([5, 2], [4, 3], [4, 0], [3, 0], ...pce)).channels, 4);
  // With mixdown fields present and associated and coupling elements, which hold no output channels.
  const pce2: [number, number][] = [[4, 0], [2, 1], [4, 3], [4, 1], [4, 1], [4, 1], [2, 0], [3, 1], [4, 1], [1, 1], [4, 0], [1, 1], [4, 0], [1, 1], [3, 0], [1, 1], [4, 0], [1, 0], [4, 0], [1, 1], [4, 0], [4, 0], [5, 0]];
  assert.equal(audioSpecificConfig(bits([5, 2], [4, 3], [4, 0], [3, 0], ...pce2)).channels, 5);
  // Depends on core coder: 14 bits of delay are passed over before the extension flag.
  assert.equal(audioSpecificConfig(bits([5, 2], [4, 3], [4, 2], [1, 0], [1, 1], [14, 0x3fff], [1, 0], [11, 0x2b7], [5, 5], [1, 1], [4, 0])).sampleRate, 96000);
  // Error-resilient LC (17): browsers don't decode it; the first fields give its rate and channels, and nothing
  // after them is read (here a sync word that would say SBR at 96 kHz if it were).
  assert.deepEqual(audioSpecificConfig(bits([5, 17], [4, 3], [4, 2], [1, 0], [1, 0], [1, 0], [11, 0x2b7], [5, 5], [1, 1], [4, 0])), { objectType: 17, sampleRate: 48000, channels: 2 });
  // Scalable (6): 3 bits of layer, then the sync word (with the layer left unread, the 11 bits would be off by 3).
  assert.equal(audioSpecificConfig(bits([5, 6], [4, 3], [4, 2], [1, 0], [1, 0], [1, 0], [3, 7], [11, 0x2b7], [5, 5], [1, 1], [4, 1])).sampleRate, 88200);
  // TwinVQ (7) has no layer field: the same bits without it.
  assert.equal(audioSpecificConfig(bits([5, 7], [4, 3], [4, 2], [1, 0], [1, 0], [1, 0], [11, 0x2b7], [5, 5], [1, 1], [4, 1])).sampleRate, 88200);
  // The extension flag: one more bit (extension flag 3) before the sync word.
  assert.equal(audioSpecificConfig(bits([5, 2], [4, 3], [4, 2], [1, 0], [1, 0], [1, 1], [1, 0], [11, 0x2b7], [5, 5], [1, 1], [4, 1])).sampleRate, 88200);
  // Explicit SBR then a sync word: not read again (SBR is already signalled): 48000 stands, not 96000.
  assert.equal(audioSpecificConfig(bits([5, 5], [4, 6], [4, 2], [4, 3], [5, 2], [1, 0], [1, 0], [1, 0], [11, 0x2b7], [5, 5], [1, 1], [4, 0])).sampleRate, 48000);
  // Explicit SBR over a core that depends on another coder: exactly 40 bits, so reading anything extra runs out.
  assert.deepEqual(audioSpecificConfig(bits([5, 5], [4, 6], [4, 2], [4, 3], [5, 2], [1, 0], [1, 1], [14, 0], [1, 0], [1, 0])), { objectType: 5, sampleRate: 48000, channels: 2 });
  // Not the sync word (0x2b6): the bits after the config are left alone.
  assert.equal(audioSpecificConfig(bits([5, 2], [4, 6], [4, 1], [3, 0], [11, 0x2b6], [5, 5], [1, 1], [4, 0])).sampleRate, 24000);
  // Exactly 16 bits left holding the sync word and type 5: read, and the SBR flag after them is missing.
  assert.throws(() => audioSpecificConfig(bits([5, 2], [4, 6], [4, 1], [3, 0], [11, 0x2b7], [5, 5])), /cut short/);
  // 15 bits left: not looked at.
  assert.equal(audioSpecificConfig(bits([5, 2], [4, 6], [4, 1], [2, 0], [11, 0x2b7], [4, 2])).sampleRate, 24000);
  // After SBR, bits that aren't the PS sync word (0x549) are left alone: still one channel.
  assert.equal(audioSpecificConfig(bits(...sbr, [11, 0x549], [1, 1])).channels, 1);
  // Exactly 12 bits left for the PS sync word and its flag: a PCE with one single channel element puts the total
  // at 16 + 39 + 21 + 12 = 88 bits, 11 whole bytes. PS makes the one channel two.
  const oneFront: [number, number][] = [[4, 0], [2, 1], [4, 3], [4, 1], [4, 0], [4, 0], [2, 0], [3, 0], [4, 0], [1, 0], [1, 0], [1, 0], [1, 0], [4, 0]];
  const exact = bits([5, 2], [4, 6], [4, 0], [3, 0], ...oneFront, [11, 0x2b7], [5, 5], [1, 1], [4, 3], [11, 0x548], [1, 1]);
  assert.equal(exact.length, 11);
  assert.deepEqual(audioSpecificConfig(exact), { objectType: 2, sampleRate: 48000, channels: 2 });
  // PS only turns one channel into two: HE-AAC v2 over 5.1 stays 6.
  assert.equal(audioSpecificConfig(bits([5, 29], [4, 6], [4, 6], [4, 3], [5, 2], [3, 0])).channels, 6);
});

test("break: AudioSpecificConfigs with reserved values, no channels, error protection, or cut short", () => {
  const no = (bytes: Uint8Array, message: string) => assert.throws(() => audioSpecificConfig(bytes), (e: unknown) => e instanceof VideoError && e.code === "mp4-codec-config" && e.message === message);
  for (const index of [13, 14]) no(bits([5, 2], [4, index], [4, 1], [3, 0]), `The audio settings (AudioSpecificConfig) use sampling frequency index ${index}, which is reserved.`);
  for (const config of [8, 9, 10, 15]) no(bits([5, 2], [4, 3], [4, config], [3, 0]), `The audio settings (AudioSpecificConfig) use channel configuration ${config}, which is reserved.`);
  no(bits([5, 2], [4, 15], [24, 0], [4, 1], [3, 0]), "The audio settings (AudioSpecificConfig) give a sample rate of 0.");
  no(bits([5, 31], [6, 4], [4, 3], [4, 0]), "The audio settings (AudioSpecificConfig) give their channels in a form not read for audio object type 36.");
  // A PCE with no elements at all.
  no(bits([5, 2], [4, 3], [4, 0], [3, 0], [4, 0], [2, 1], [4, 3], [4, 0], [4, 0], [4, 0], [2, 0], [3, 0], [4, 0], [1, 0], [1, 0], [1, 0]), "The audio settings (AudioSpecificConfig) give no channels.");
  for (const bytes of [new Uint8Array(0), Uint8Array.from([0x12]), bits([5, 31], [3, 0]), bits([5, 2], [4, 15], [16, 0])]) no(bytes, "The audio settings (AudioSpecificConfig) are cut short.");
});

test("esds: mp4a.40.N and the AudioSpecificConfig; the rate and channels a decoder gives replace the entry's", async () => {
  // AAC-LC 44.1 kHz stereo in a sample entry claiming 1 channel at 8 kHz: the config wins.
  const t = await audio("mp4a", [esds(0x40, Uint8Array.from([0x12, 0x10]))], { channels: 1, sampleRate: 8000 });
  assert.deepEqual([t.decoder, t.sampleRate, t.channels], [{ codec: "mp4a.40.2", description: Uint8Array.from([0x12, 0x10]) }, 44100, 2]);
  assert.equal((await audio("mp4a", [esds(0x40, Uint8Array.from([0x2b, 0x11, 0x88, 0x00]))])).decoder!.codec, "mp4a.40.5");
  // MPEG-2 AAC LC (object type indication 0x67): its own short string.
  // MPEG-2 AAC Main, LC and SSR (0x66, 0x67, 0x68).
  for (const oti of [0x66, 0x67, 0x68]) assert.equal((await audio("mp4a", [esds(oti, ascLc(48000, 2))])).decoder!.codec, `mp4a.${oti.toString(16)}`);
  // MP3 in MP4 (0x6b, or 0x69 for MPEG-2's): "mp3", no description, the entry's rate and channels.
  for (const oti of [0x6b, 0x69]) {
    const mp3 = await audio("mp4a", [esds(oti, null)], { channels: 2, sampleRate: 44100 });
    assert.deepEqual([mp3.decoder, mp3.sampleRate, mp3.channels], [{ codec: "mp3", description: null }, 44100, 2]);
  }
  // Another object type (0xdd, Vorbis's private one): no settings a browser takes from here; not refused.
  assert.equal((await audio("mp4a", [esds(0xdd, null)])).decoder, null);
  // ES descriptor flags: a stream it depends on (2 bytes), a URL (length + text), an OCR stream (2 bytes), then the rest.
  const flagged = full("esds", 0, 0, descriptor(3, u16(1), u8(0xe0), u16(9), u8(3), cc("abc"), u16(7), descriptor(4, u8(0x40), u8(0x15), zeros(11), descriptor(5, Uint8Array.from([0x12, 0x10])))));
  assert.equal((await audio("mp4a", [flagged])).sampleRate, 44100);
  // Sizes in more than one byte (0x80 0x80 0x80 0x15: the 7-bit groups 0, 0, 0, 21), as FFmpeg writes them; other
  // descriptors (tag 9 in the ES descriptor, 7 in the decoder config) passed over. Decoder config: 13 bytes of
  // fields, tag 7 (3 bytes), tag 5 with a 2-byte size (5 bytes) = 21. ES: 3 bytes of fields, tag 9 (3), the
  // decoder config (1 + 4 + 21 = 26), the SL config (3) = 35.
  const wide = full("esds", 0, 0, u8(3), Uint8Array.from([0x80, 0x80, 0x80, 35]), u16(1), u8(0), u8(9), u8(1), u8(0), u8(4), Uint8Array.from([0x80, 0x80, 0x80, 21]), u8(0x40), u8(0x15), zeros(11), u8(7), u8(1), u8(0), u8(5), Uint8Array.from([0x80, 2]), Uint8Array.from([0x12, 0x10]), u8(6), u8(1), u8(2));
  assert.equal((await audio("mp4a", [wide])).channels, 2);
  // A size of 128 and more: 0x81 0x00 is 1 × 128 + 0. A 128-byte descriptor (tag 9) before the decoder config;
  // the ES descriptor: 3 + 131 + 19 = 153 = 0x81 0x19.
  const big = full("esds", 0, 0, u8(3), Uint8Array.from([0x81, 0x19]), u16(1), u8(0), u8(9), Uint8Array.from([0x81, 0x00]), zeros(128), descriptor(4, u8(0x40), u8(0x15), zeros(11), descriptor(5, Uint8Array.from([0x12, 0x10]))));
  assert.equal((await audio("mp4a", [big])).sampleRate, 44100);
  // The 96 kHz fixture: its entry's rate is 0 (16.16 can't hold 96000); the config gives 96000 and 2 channels.
  const hi = (await fixture("aac-96k-stereo.mp4"))[0];
  assert.deepEqual([hi.decoder!.codec, hex(hi.decoder!.description), hi.sampleRate, hi.channels], ["mp4a.40.2", "101056e500", 96000, 2]);
});

test("esds inside QuickTime's wave box", async () => {
  const wave = box("wave", box("frma", cc("mp4a")), box("mp4a", zeros(4)), esds(0x40, Uint8Array.from([0x12, 0x10])), u32(8), u32(0));
  const t = await audio("mp4a", [wave], { soundVersion: 1 });
  assert.deepEqual([t.decoder!.codec, t.sampleRate, t.channels], ["mp4a.40.2", 44100, 2]);
  await refuses(audio("mp4a", [box("wave", esds(0x40, ascLc(48000, 1)), esds(0x40, ascLc(48000, 1)))]), "mp4-box-duplicate", `Track 1's sound settings has 2 "esds" boxes where there should be one.`);
  await refuses(audio("mp4a", [box("wave", box("frma", cc("mp4a")))]), "mp4-codec-config", `Track 1's sample entry is MPEG-4 audio but has no "esds" box, so a decoder can't be set up for it.`);
});

test("break: AAC settings missing or malformed", async () => {
  await refuses(audio("mp4a", []), "mp4-codec-config", `Track 1's sample entry is MPEG-4 audio but has no "esds" box, so a decoder can't be set up for it.`);
  await refuses(audio("mp4a", [esds(0x40, null)]), "mp4-codec-config", "Track 1's sample entry's audio settings (esds) have no AudioSpecificConfig (descriptor 5), which AAC needs.");
  await refuses(audio("mp4a", [full("esds", 0, 0, descriptor(4, zeros(13)))]), "mp4-codec-config", "Track 1's sample entry's audio settings (esds) start with descriptor 4, not an ES descriptor (3).");
  await refuses(audio("mp4a", [full("esds", 0, 0, descriptor(3, u16(1), u8(0), descriptor(6, u8(2))))]), "mp4-codec-config", "Track 1's sample entry's audio settings (esds) have no decoder configuration (descriptor 4).");
  await refuses(audio("mp4a", [full("esds", 0, 0, u8(3), u8(40), u16(1), u8(0))]), "mp4-codec-config", "An audio settings descriptor (esds, tag 3) says it is 40 bytes long, past the end of what holds it.");
  await refuses(audio("mp4a", [full("esds", 0, 0, u8(3), Uint8Array.from([0x80, 0x80, 0x80, 0x80, 1]))]), "mp4-codec-config", "An audio settings descriptor (esds) has a size of more than four bytes.");
  await refuses(audio("mp4a", [esds(0x40, Uint8Array.from([0x12]))]), "mp4-codec-config", "The audio settings (AudioSpecificConfig) are cut short.");
  await refuses(audio("mp4a", [full("esds", 0, 0, u8(3))]), "mp4-box-short");
});

// ---------------------------------------------------------------- Opus

const dOps = (version: number, channels: number, preSkip: number, rate: number, gain: number, family: number, table: number[] = []) =>
  box("dOps", u8(version), u8(channels), u16(preSkip), u32(rate), be(2, gain), u8(family), Uint8Array.from(table));

test("dOps: \"opus\", 48 kHz, and the Ogg OpusHead a decoder takes (the same fields, little-endian)", async () => {
  // Stereo, pre-skip 312 (0x0138), input rate 44100 (0x0000ac44), gain −256 (0xff00), family 0. OpusHead:
  // "OpusHead" 01 02 3801 44ac0000 00ff 00.
  const t = await audio("Opus", [dOps(0, 2, 312, 44100, -256, 0)]);
  assert.deepEqual([t.decoder!.codec, hex(t.decoder!.description), t.sampleRate, t.channels], ["opus", "4f707573486561640102380144ac000000ff00", 48000, 2]);
  // Family 1, 6 channels (5.1): stream count 4, coupled 2, mapping 0 4 1 2 3 5 follow in the same order.
  const six = await audio("Opus", [dOps(0, 6, 0, 48000, 0, 1, [4, 2, 0, 4, 1, 2, 3, 5])]);
  assert.equal(hex(six.decoder!.description), "4f707573486561640106000080bb0000000001" + "0402000401020305");
  assert.equal(six.channels, 6);
  // The fixture, as FFmpeg made it from the same box: identical bytes.
  const opus = (await fixture("hevc-opus.mp4"))[1];
  assert.deepEqual([opus.decoder!.codec, hex(opus.decoder!.description), opus.channels, opus.sampleRate], ["opus", "4f707573486561640101380180bb0000000000", 1, 48000]);
});

test("break: Opus settings missing, of another version, with no channels or too many for family 0, or a table cut short", async () => {
  await refuses(audio("Opus", []), "mp4-codec-config", /is Opus but has no "dOps" box/);
  await refuses(audio("Opus", [dOps(1, 2, 0, 48000, 0, 0)]), "mp4-codec-config", "Track 1's sample entry's Opus settings (dOps) are version 1; only version 0 exists.");
  await refuses(audio("Opus", [dOps(0, 0, 0, 48000, 0, 0)]), "mp4-codec-config", "Track 1's sample entry's Opus settings (dOps) give 0 channels.");
  await refuses(audio("Opus", [dOps(0, 3, 0, 48000, 0, 0)]), "mp4-codec-config", "Track 1's sample entry's Opus settings (dOps) give 3 channels with mapping family 0, which holds 1 or 2.");
  await refuses(audio("Opus", [dOps(0, 6, 0, 48000, 0, 1, [4, 2, 0, 4, 1])]), "mp4-box-short");
});

// ---------------------------------------------------------------- colour

const nclx = (cp: number, tc: number, mc: number, full: boolean) => box("colr", cc("nclx"), u16(cp), u16(tc), u16(mc), u8(full ? 0x80 : 0));

test("colr: nclx numbers and range, QuickTime's nclc (range not given), an ICC profile kept as bytes", async () => {
  const t = await video("avc1", AVCC, nclx(9, 16, 9, true));
  assert.deepEqual([t.colour, t.icc], [{ primaries: 9, transfer: 16, matrix: 9, fullRange: true }, null]);
  assert.deepEqual((await video("avc1", AVCC, nclx(1, 1, 1, false))).colour, { primaries: 1, transfer: 1, matrix: 1, fullRange: false });
  // Only the top bit is the range flag.
  assert.equal((await video("avc1", AVCC, box("colr", cc("nclx"), u16(1), u16(1), u16(1), u8(0x7f)))).colour!.fullRange, false);
  assert.deepEqual((await video("avc1", AVCC, box("colr", cc("nclc"), u16(6), u16(1), u16(6)))).colour, { primaries: 6, transfer: 1, matrix: 6, fullRange: null });
  const profile = Uint8Array.from({ length: 40 }, (_, i) => i);
  for (const kind of ["prof", "rICC"]) {
    const p = await video("avc1", AVCC, box("colr", cc(kind), profile));
    assert.deepEqual([p.colour, p.icc], [null, profile], kind);
  }
  // Both: numbers and a profile.
  const both = await video("avc1", AVCC, nclx(1, 13, 1, true), box("colr", cc("prof"), profile));
  assert.deepEqual([both.colour!.transfer, both.icc], [13, profile]);
  // A colour type this reader doesn't know is passed over.
  const unknown = await video("avc1", AVCC, box("colr", cc("abcd"), zeros(4)));
  assert.deepEqual([unknown.colour, unknown.icc], [null, null]);
  // A colr box beats VP9's vpcC numbers.
  assert.deepEqual((await video("vp09", vpcC(1, 0, 10, 8, 1, false, 2, 2, 2), nclx(1, 1, 1, true))).colour, { primaries: 1, transfer: 1, matrix: 1, fullRange: true });
  // The fixture: colr nclx 1 1 1 full (FFmpeg reads bt709 and range pc: checked in mp4.test.ts).
  assert.deepEqual((await fixture("h264-colr-full.mp4"))[0].colour, { primaries: 1, transfer: 1, matrix: 1, fullRange: true });
  // No colr: null (the stream carries its own colour, read by the decoder).
  assert.deepEqual([(await fixture("h264-bframes-aac.mp4"))[0].colour, (await fixture("h264-bframes-aac.mp4"))[0].icc], [null, null]);
});

test("break: two colour-number boxes or two profiles, or an nclx cut short", async () => {
  await refuses(video("avc1", AVCC, nclx(1, 1, 1, false), box("colr", cc("nclc"), u16(1), u16(1), u16(1))), "mp4-box-duplicate", "Track 1's sample entry has two colour boxes giving colour numbers where there should be one.");
  await refuses(video("avc1", AVCC, box("colr", cc("prof"), zeros(2)), box("colr", cc("rICC"), zeros(2))), "mp4-box-duplicate", "Track 1's sample entry has two colour profiles where there should be one.");
  await refuses(video("avc1", AVCC, box("colr", cc("nclx"), u16(1), u16(1), u16(1))), "mp4-box-short", /"colr" box/);
  await refuses(video("avc1", AVCC, box("colr", cc("ncl"))), "mp4-box-short");
});

// ---------------------------------------------------------------- the entry

test("sample entries: other codecs give no settings; audio and other tracks no colour; up to 7 zero bytes of padding after the boxes", async () => {
  // ProRes (apcn): no decoder settings, not refused (the probe says browsers can't play it).
  assert.deepEqual([(await video("apcn")).decoder, (await video("apcn")).colour], [null, null]);
  assert.equal((await audio("ac-3", [])).decoder, null);
  assert.equal((await track({ handler: "tmcd", codec: "tmcd" })).decoder, null);
  // A track that is neither video nor sound is not read for settings, whatever its entry is called.
  assert.equal((await track({ handler: "text", codec: "mp4a", config: [] })).decoder, null);
  // Padding: QuickTime writers may end an entry with zero bytes that aren't a box.
  for (const n of [1, 4, 7]) assert.equal((await video("avc1", AVCC, zeros(n))).decoder!.codec, "avc1.42c01e", `${n} zero bytes`);
  // 8 zero bytes are a box header (size 0: to the end, type "\0\0\0\0"), which is passed over too.
  assert.equal((await video("avc1", AVCC, zeros(8))).decoder!.codec, "avc1.42c01e");
  // Non-zero leftovers are refused: a header needs 8 bytes.
  await refuses(video("avc1", AVCC, Uint8Array.from([0, 0, 1])), "mp4-box-short", /header needs 8 bytes and 3 are left/);
  await refuses(video("avc1", AVCC, u32(100), cc("free")), "mp4-box-size");
  // The colour and codec boxes in any order.
  assert.equal((await video("avc1", nclx(1, 1, 1, false), box("pasp", u32(1), u32(1)), AVCC)).decoder!.codec, "avc1.42c01e");
});
