// F1c1: the MP4/MOV reader. Exact agreement with FFmpeg's reading of every
// MP4 fixture, a tiny file built by hand with its times worked out, the
// variants real files use, a seeded comparison with a simple model, and one
// break for each refusal, each with its own VideoError code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { blobSource, bytesSource, MAX_MOOV_BYTES, MAX_SAMPLES, mp4Sample, readMp4, type ByteSource, type Mp4File, type Mp4Track } from "../src/mp4/index.ts";
import { VideoError, type VideoErrorCode } from "../src/errors.ts";
import { AVCC, be, box, buildMp4, cc, concat, find, full, IDENTITY, mulberry32, u16, u32, u64, u8, zeros, type FileSpec, type TrackSpec } from "./mp4-build.ts";

const fixtures = fileURLToPath(new URL("./fixtures/", import.meta.url));
const oracle = JSON.parse(readFileSync(join(fixtures, "oracle.json"), "utf8"));
const read = (bytes: Uint8Array) => readMp4(bytesSource(bytes));
const samples = (t: Mp4Track) => Array.from({ length: t.samples.count }, (_, k) => mp4Sample(t, k));

// ---------------------------------------------------------------- the oracle

// FFmpeg's names for the sample entry codes in the fixtures.
const CODEC: Record<string, string> = { avc1: "h264", mp4a: "aac", hvc1: "hevc", Opus: "opus", vp09: "vp9", av01: "av1" };
// FFmpeg's names for the colour numbers in the fixtures (ISO/IEC 23091-2: 1 is BT.709 for each, 2 unspecified).
const PRIMARIES: Record<number, string | null> = { 1: "bt709", 2: null };
const TRANSFER: Record<number, string | null> = { 1: "bt709", 2: null };
const MATRIX: Record<number, string | null> = { 1: "bt709", 2: null };
const hex = (b: Uint8Array | null) => (b ? Buffer.from(b).toString("hex") : null);

test("agrees exactly with FFmpeg on every MP4 fixture: every packet's times, size, byte offset and keyframe flag, every shown frame", async () => {
  const mp4s = oracle.files.filter((f: any) => f.file.endsWith(".mp4"));
  assert.equal(mp4s.length, 14);
  for (const file of mp4s) {
    const m = await read(readFileSync(join(fixtures, file.file)));
    assert.equal(m.tracks.length, file.streams.length, file.file);
    file.streams.forEach((s: any, i: number) => {
      const t = m.tracks[i];
      const where = `${file.file} stream ${i}`;
      assert.equal(t.kind, s.type, where);
      assert.equal(CODEC[t.codec], s.codec, where);
      assert.equal(t.codec, s.codecTag, where);
      // F1c2: the description a decoder is given is exactly the configuration FFmpeg hands its own decoder (extradata):
      // avcC, hvcC and av1C bodies, the AudioSpecificConfig, OpusHead made from dOps; VP9 has none.
      assert.equal(hex(t.decoder!.description), s.extradata, where);
      // FFmpeg's time base for an MP4 track is 1 / the track's timescale.
      assert.deepEqual([1, t.timescale], s.timeBase, where);
      // How FFmpeg reports times: it moves every packet by the edit list, so
      // its pts is our pts (cts − mediaTime + delay) and its dts is our dts
      // moved the same way (dts + shift). A packet the edit list hides is
      // "discard". Worked through for h264-bframes-aac.mp4's video: elst
      // media time 1024, no gap, so shift = −1024; sample 1 has dts 0 and
      // ctts 1024, so cts 1024: FFmpeg's pts 0, dts −1024, as its JSON says.
      //
      // FFmpeg also keeps every pts at or after its dts: in a track with
      // negative composition offsets and no edit list it moves every pts
      // later by the most negative offset (its "dts shift"). Order and spacing
      // are the same; the file's own presentation times are ours. Worked
      // through for h264-frag-moof-base.mp4: offsets down to −512, so FFmpeg's
      // first frame is at 512 where the file puts it at 0.
      let lowest = 0;
      for (let k = 0; k < t.samples.count; k++) lowest = Math.min(lowest, t.samples.ctsOffset[k]);
      const ffmpegShift = t.edits.length === 0 ? -lowest : 0;
      if (file.file === "h264-frag-moof-base.mp4") assert.equal(ffmpegShift, 512);
      assert.equal(t.samples.count, s.packets.length, where);
      s.packets.forEach((p: any, k: number) => {
        const ours = mp4Sample(t, k);
        const at = `${where} packet ${k}`;
        assert.equal(ours.pts + ffmpegShift, p.pts, at);
        assert.equal(ours.dts + t.shift, p.dts, at);
        assert.equal(ours.key, p.key, at);
        assert.equal(!ours.shown, p.discard, at);
        assert.equal(ours.size, p.size, at);
        assert.equal(ours.offset, p.pos, at);
        // FFmpeg leaves out packet durations on the variable-rate file; where it gives one it is the stts duration.
        // In a fragmented file's audio it gives AAC's frame length (1024) instead of the trun's:
        // there ours must reach FFmpeg's next decode time, or for the last its stream length.
        if (p.duration !== null && !(m.fragmented && t.kind === "audio")) assert.equal(ours.duration, p.duration, at);
        if (m.fragmented) assert.equal(ours.dts + ours.duration, k + 1 < s.packets.length ? s.packets[k + 1].dts : s.durationTs, at);
      });
      if (s.type === "video") {
        // The decoded frames, in presentation order: the shown samples sorted by pts.
        const shown = samples(t).filter((x) => x.shown).sort((x, y) => x.pts - y.pts);
        assert.deepEqual(shown.map((x) => x.pts + ffmpegShift), s.frames.map((f: any) => f.pts), where);
        assert.deepEqual(shown.map((x) => x.key), s.frames.map((f: any) => f.key), where);
        assert.deepEqual([t.width, t.height], [s.width, s.height], where);
        // FFmpeg's rotation is counterclockwise; ours is the clockwise turn: 360 − theirs.
        assert.equal(t.rotation, (360 - s.rotation) % 360, where);
        // Colour where the file's sample entry gives it (colr, or VP9's vpcC); FFmpeg may also read it from the stream.
        if (t.colour) {
          assert.deepEqual([PRIMARIES[t.colour.primaries], TRANSFER[t.colour.transfer], MATRIX[t.colour.matrix], t.colour.fullRange ? "pc" : "tv"], [s.colour.primaries, s.colour.transfer, s.colour.space, s.colour.range], where);
        }
      } else {
        assert.deepEqual([t.channels, t.sampleRate], [s.channels, s.sampleRate], where);
      }
    });
  }
});

test("the fixtures' particular cases read as their names say", async () => {
  const get = async (name: string) => read(readFileSync(join(fixtures, name)));
  // Rotation: the display matrix (0, −1, 1, 0) turns right into up, a quarter
  // turn counterclockwise, which is 270 degrees clockwise.
  const turned = await get("h264-rotate-90.mp4");
  assert.equal(turned.tracks[0].rotation, 270);
  assert.equal((await get("h264-2997.mp4")).tracks[0].rotation, 0);
  // The edit list file: media time 8704 = 17 frames of 512, so frame ids
  // (sample numbers in display order) 0-14 are hidden and 15 shows first at 0.
  const cut = (await get("h264-edit-list.mp4")).tracks[0];
  assert.deepEqual(cut.edits, [{ segmentDuration: 1500, mediaTime: 8704, rate: 0x10000 }]);
  assert.equal(samples(cut).filter((x) => !x.shown).length, 15);
  // No audio track in the 29.97 file; no video in the AAC file.
  assert.deepEqual((await get("h264-2997.mp4")).tracks.map((t) => t.kind), ["video"]);
  assert.deepEqual((await get("aac-no-video.mp4")).tracks.map((t) => t.kind), ["audio"]);
  const b = await get("h264-bframes-aac.mp4");
  assert.equal(b.majorBrand, "isom");
  assert.deepEqual(b.compatibleBrands, ["isom", "iso2", "avc1", "mp41"]);
  assert.equal(b.movieTimescale, 1000);
  assert.equal(b.movieDuration, 2000);
  assert.equal(b.tracks[0].handler, "vide");
  assert.equal(b.tracks[0].mediaDuration, 30720);
  assert.equal(b.tracks[1].id, 2);
});

test("WebM files are not MP4s: refused as not-mp4, the first box doesn't look like a box", async () => {
  for (const name of ["vp9-opus.webm", "av1.webm"]) {
    await assert.rejects(read(readFileSync(join(fixtures, name))), (e: VideoError) => e.code === "mp4-not-mp4");
  }
});

// ------------------------------------------------- the hand-worked tiny file

// Three samples, an edit list that starts at sample 2. Every byte is written
// below; offsets in brackets.
//   [0]  ftyp, 20 bytes: size 20, "ftyp", major "isom", minor 512, compatible "isom".
//   [20] mdat, 26 bytes: header 8, then sample 1 (5 bytes of A1) at [28],
//        sample 2 (6 bytes of B2) at [33], sample 3 (7 bytes of C3) at [39].
//   [46] moov: movie timescale 1000; one video track, timescale 1000.
//        stts: 3 samples of 100 ticks, so dts = 0, 100, 200 (no ctts, so cts = dts).
//        stss: samples 1 and 3 are keyframes.
//        stsc: one run, chunk 1 holds 3 samples; stco: chunk 1 at [28].
//        stsz: 5, 6, 7 bytes; so offsets 28, 28 + 5 = 33, 33 + 6 = 39.
//        elst: one edit, 200 movie ticks from media time 100 at speed 1.
// The edit shows media times 100 ≤ cts < 100 + 200 × 1000 / 1000 = 300:
// sample 1 (cts 0) is hidden; sample 2 (cts 100) shows at pts 100 − 100 = 0;
// sample 3 (cts 200) at pts 100. FFmpeg 6.1.1 reads this file the same
// (`ffprobe -show_packets`, with the sample entry's "avc1" changed to "none"
// so it doesn't try to decode the made-up bytes): pts −100/0/100, dts
// −100/0/100, pos 28/33/39, sizes 5/6/7, flags KD_/___/K__ (key, discard).
const tiny = concat(
  box("ftyp", cc("isom"), u32(512), cc("isom")),
  box("mdat", new Uint8Array(5).fill(0xa1), new Uint8Array(6).fill(0xb2), new Uint8Array(7).fill(0xc3)),
  box("moov",
    full("mvhd", 0, 0, u32(0), u32(0), u32(1000), u32(200), u32(0x10000), u16(0x100), zeros(10), ...IDENTITY.map((x) => be(4, x)), zeros(24), u32(2)),
    box("trak",
      full("tkhd", 0, 3, u32(0), u32(0), u32(1), zeros(4), u32(200), zeros(8), u16(0), u16(0), u16(0), zeros(2), ...IDENTITY.map((x) => be(4, x)), u32(16 << 16), u32(16 << 16)),
      box("edts", full("elst", 0, 0, u32(1), u32(200), u32(100), u32(0x10000))),
      box("mdia",
        full("mdhd", 0, 0, u32(0), u32(0), u32(1000), u32(300), u16(0x55c4), u16(0)),
        full("hdlr", 0, 0, u32(0), cc("vide"), zeros(12), u8(0)),
        box("minf",
          full("vmhd", 0, 1, zeros(8)),
          box("dinf", full("dref", 0, 0, u32(1), full("url ", 0, 1))),
          box("stbl",
            full("stsd", 0, 0, u32(1), box("avc1", zeros(6), u16(1), zeros(16), u16(16), u16(16), u32(0x480000), u32(0x480000), zeros(4), u16(1), zeros(32), u16(24), be(2, -1), AVCC)),
            full("stts", 0, 0, u32(1), u32(3), u32(100)),
            full("stss", 0, 0, u32(2), u32(1), u32(3)),
            full("stsc", 0, 0, u32(1), u32(1), u32(3), u32(1)),
            full("stsz", 0, 0, u32(0), u32(3), u32(5), u32(6), u32(7)),
            full("stco", 0, 0, u32(1), u32(28)),
          ),
        ),
      ),
    ),
  ),
);

test("hand-worked: a tiny MP4 of 3 samples with an edit list starting at sample 2", async () => {
  assert.equal(find(tiny, "mdat"), 20);
  assert.equal(find(tiny, "moov"), 46);
  const m = await read(tiny);
  const t = m.tracks[0];
  assert.deepEqual([t.kind, t.codec, t.timescale, t.width, t.height, t.rotation], ["video", "avc1", 1000, 16, 16, 0]);
  assert.deepEqual([t.shift, t.shownFrom, t.shownTo], [-100, 100, 300]);
  assert.deepEqual(samples(t), [
    { dts: 0, cts: 0, pts: -100, duration: 100, offset: 28, size: 5, key: true, shown: false },
    { dts: 100, cts: 100, pts: 0, duration: 100, offset: 33, size: 6, key: false, shown: true },
    { dts: 200, cts: 200, pts: 100, duration: 100, offset: 39, size: 7, key: true, shown: true },
  ]);
  // The byte ranges hold the samples' own bytes.
  for (const [k, fill] of [[0, 0xa1], [1, 0xb2], [2, 0xc3]]) {
    const s = mp4Sample(t, k);
    assert.ok(tiny.subarray(s.offset, s.offset + s.size).every((x) => x === fill));
  }
  // The whole sample entry is kept: 86 bytes of fixed fields, then the 25-byte avcC (F1c2).
  assert.equal(t.sampleEntry.length, 111);
  assert.deepEqual(t.decoder, { codec: "avc1.42c01e", description: AVCC.subarray(8) });
  assert.equal(String.fromCharCode(...t.sampleEntry.subarray(4, 8)), "avc1");
});

test("mp4Sample refuses a sample number that isn't there", async () => {
  const t = (await read(tiny)).tracks[0];
  for (const k of [-1, 3, 1.5, NaN]) assert.throws(() => mp4Sample(t, k), new RangeError(`sample ${k} of 3`));
});

test("a File or Blob is read through blobSource, the same as bytes in memory", async () => {
  const fromBlob = await readMp4(blobSource(new Blob([tiny])));
  assert.deepEqual(samples(fromBlob.tracks[0]), samples((await read(tiny)).tracks[0]));
});

test("only box headers and the movie box are read, never the media data", async () => {
  const asked: [number, number][] = [];
  const source: ByteSource = { size: tiny.length, read: async (o, n) => (asked.push([o, n]), tiny.subarray(o, o + n)) };
  await readMp4(source);
  // ftyp's header, mdat's header, moov's header, then ftyp whole and moov whole.
  assert.deepEqual(asked, [[0, 16], [20, 16], [46, 16], [0, 20], [46, tiny.length - 46]]);
});

// ------------------------------------------------------ variants real files use

const video = (over: Partial<TrackSpec> = {}): TrackSpec => ({ stts: [[3, 100]], sizes: [5, 6, 7], stsc: [[1, 3, 1]], ...over });
const one = async (over: Partial<TrackSpec> = {}, file: Partial<FileSpec> = {}) => (await read(buildMp4({ tracks: [video(over)], ...file }))).tracks[0];

test("compact sizes (stz2 at 4, 8 and 16 bits) and 64-bit chunk offsets (co64) read the same as stsz and stco", async () => {
  const plain = samples(await one({ sizes: [5, 6, 7] }));
  for (const stz2 of [4, 8, 16] as const) assert.deepEqual(samples(await one({ stz2 })), plain, `stz2 ${stz2}`);
  assert.deepEqual(samples(await one({ co64: true })), plain);
  // 4-bit sizes with an even count: the last byte holds two.
  const even = await one({ stz2: 4, stts: [[4, 100]], sizes: [15, 1, 0, 9], stsc: [[1, 4, 1]] });
  assert.deepEqual(samples(even).map((s) => s.size), [15, 1, 0, 9]);
  // One size for every sample (the builder's ftyp is 24 bytes and mdat's header 8, so data starts at 32).
  const same = await one({ constantSize: true, sizes: [4, 4, 4] });
  assert.deepEqual(samples(same).map((s) => [s.offset, s.size]), [[32, 4], [36, 4], [40, 4]]);
});

test("composition offsets: B-frame order, negative offsets (ctts version 1) and none", async () => {
  // Decode order I P B (dts 0, 100, 200); shown I B P: offsets 100, 200, 0
  // give cts 100, 300, 200.
  const b = await one({ ctts: [[1, 100], [1, 200], [1, 0]] });
  assert.deepEqual(samples(b).map((s) => s.cts), [100, 300, 200]);
  // Version 1, signed: offsets 0, 100, −100 give cts 0, 200, 100.
  const neg = await one({ ctts: [[1, 0], [1, 100], [1, -100]], cttsVersion: 1 });
  assert.deepEqual(samples(neg).map((s) => s.cts), [0, 200, 100]);
});

test("keyframes: no stss means every sample is one; an empty stss means none is", async () => {
  assert.deepEqual(samples(await one()).map((s) => s.key), [true, true, true]);
  assert.deepEqual(samples(await one({ stss: [] })).map((s) => s.key), [false, false, false]);
  assert.deepEqual(samples(await one({ stss: [2] })).map((s) => s.key), [false, true, false]);
});

test("chunks: several runs of chunks, samples laid out chunk by chunk", async () => {
  // 7 samples: chunks 1-2 hold 2 each, chunk 3 holds 3; sizes 1..7.
  const t = await one({ stts: [[7, 10]], sizes: [1, 2, 3, 4, 5, 6, 7], stsc: [[1, 2, 1], [3, 3, 1]], chunkOffsets: [100, 50, 10] }, { after: [box("free", zeros(200))] });
  // Chunk 1 at 100: samples 1, 2 at 100, 101. Chunk 2 at 50: samples 3, 4 at 50, 53.
  // Chunk 3 at 10: samples 5, 6, 7 at 10, 15, 21.
  assert.deepEqual(samples(t).map((s) => s.offset), [100, 101, 50, 53, 10, 15, 21]);
});

test("edit lists: a gap before the track, rounded up to the track's next tick; a segment of 0 runs to the end; no edit list shows all", async () => {
  // Movie timescale 600, track 1000. A gap of 1 movie tick is 1000 / 600 =
  // 1.67 track ticks: the delay moves up to 2. Then the media from 0 at speed
  // 1 for 180 movie ticks = 300 track ticks, all of it: pts = cts + 2.
  const gap = await one({ edits: [[1, -1, 0x10000], [180, 0, 0x10000]] }, { movieTimescale: 600 });
  assert.deepEqual([gap.shift, gap.shownFrom, gap.shownTo], [2, 0, 300]);
  assert.deepEqual(samples(gap).map((s) => [s.pts, s.shown]), [[2, true], [102, true], [202, true]]);
  // Two gaps add up first (3 + 3 movie ticks = 10 track ticks exactly) before rounding.
  const two = await one({ edits: [[3, -1, 0x10000], [3, -1, 0x10000], [180, 0, 0x10000]] }, { movieTimescale: 600 });
  assert.equal(two.shift, 10);
  // Segment 0: from media time 100 to the end.
  const rest = await one({ edits: [[0, 100, 0x10000]] });
  assert.deepEqual(samples(rest).map((s) => [s.pts, s.shown]), [[-100, false], [0, true], [100, true]]);
  // A version 1 (64-bit) edit list reads the same as version 0.
  assert.deepEqual(samples(await one({ edits: [[200, 100, 0x10000]], elstVersion: 1 })), samples(await one({ edits: [[200, 100, 0x10000]] })));
  // No edit list: every sample shown at its cts.
  const none = await one();
  assert.deepEqual([none.shift, none.shownFrom, none.shownTo], [0, -Infinity, Infinity]);
});

test("edit list end: exact, with one movie tick of rounding allowed past the media", async () => {
  // Track 1000 ticks a second, movie 600, media 0-300. An edit of S movie
  // ticks from media time 0 ends at S × 1000 / 600. One movie tick is 1.67
  // track ticks, so the edit may end up to 301.67: S × 1000 ≤ 300 × 600 + 1000,
  // S ≤ 181. S = 181 is allowed; S = 182 is refused.
  const ok = await one({ edits: [[181, 0, 0x10000]] }, { movieTimescale: 600 });
  assert.equal(ok.shownTo, 302); // ceil(181000 / 600) = ceil(301.67)
  await assert.rejects(one({ edits: [[182, 0, 0x10000]] }, { movieTimescale: 600 }), (e: VideoError) => e.code === "mp4-edit-list-length");
  // An edit ending part way: 150 movie ticks = 250 track ticks from 0 shows cts 0, 100, 200 (200 < 250).
  const part = await one({ edits: [[150, 0, 0x10000]] }, { movieTimescale: 600 });
  assert.deepEqual(samples(part).map((s) => s.shown), [true, true, true]);
  // 120 movie ticks = 200 track ticks: cts 200 is not < 200, hidden.
  const short = await one({ edits: [[120, 0, 0x10000]] }, { movieTimescale: 600 });
  assert.deepEqual(samples(short).map((s) => s.shown), [true, true, false]);
});

test("rotation: the four right-angle display matrices", async () => {
  const U = 0x10000;
  const m = (a: number, b: number, c: number, d: number) => [a, b, 0, c, d, 0, 0, 0, 0x40000000];
  assert.equal((await one({ matrix: m(U, 0, 0, U) })).rotation, 0);
  // iPhone portrait: (0, 1, −1, 0) takes right to down, a quarter turn clockwise.
  assert.equal((await one({ matrix: m(0, U, -U, 0) })).rotation, 90);
  assert.equal((await one({ matrix: m(-U, 0, 0, -U) })).rotation, 180);
  assert.equal((await one({ matrix: m(0, -U, U, 0) })).rotation, 270);
  // A translation alone doesn't change the turn.
  assert.equal((await one({ matrix: [0, U, 0, -U, 0, 0, 640 * U, 0, 0x40000000] })).rotation, 90);
});

test("audio: channels and sample rate from MP4 and QuickTime sound descriptions (versions 0, 1, 2)", async () => {
  const audio = (over: Partial<TrackSpec>) => one({ handler: "soun", codec: "mp4a", ...over });
  const v0 = await audio({ channels: 2, sampleRate: 44100 });
  assert.deepEqual([v0.kind, v0.channels, v0.sampleRate, v0.width, v0.rotation], ["audio", 2, 44100, 0, 0]);
  assert.deepEqual([(await audio({ soundVersion: 1, channels: 6, sampleRate: 48000 })).channels, (await audio({ soundVersion: 1, channels: 6, sampleRate: 48000 })).sampleRate], [6, 48000]);
  const v2 = await audio({ soundVersion: 2, channels: 2, sampleRate: 96000 });
  assert.deepEqual([v2.channels, v2.sampleRate], [2, 96000]);
  // An audio track's display matrix isn't read.
  assert.equal((await audio({ matrix: [1, 2, 3, 4, 5, 6, 7, 8, 9] })).rotation, 0);
});

test("other tracks (timecode, text) are read as kind other; an old MOV without ftyp reads", async () => {
  const f = await read(buildMp4({ ftyp: false, tracks: [video(), video({ handler: "tmcd", codec: "tmcd" })] }));
  assert.equal(f.majorBrand, null);
  assert.deepEqual(f.compatibleBrands, []);
  assert.deepEqual(f.tracks.map((t) => [t.kind, t.handler, t.codec]), [["video", "vide", "avc1"], ["other", "tmcd", "tmcd"]]);
});

test("a track with no samples reads as empty", async () => {
  const t = await one({ stts: [], sizes: [], stsc: [] });
  assert.equal(t.samples.count, 0);
});

// ----------------------------------------------- seeded: against a simple model

// The model works sample by sample with nothing shared with the reader: it
// expands each table into one list per sample, walks chunks one at a time,
// and finds the edit's delay by counting up.
function model(t: TrackSpec, movieTs: number) {
  const offsets = t.chunkOffsets!;
  const ts = t.timescale ?? 1000;
  const durations = t.stts.flatMap(([c, d]) => Array<number>(c).fill(d));
  const dts = durations.map((_, k) => durations.slice(0, k).reduce((a, b) => a + b, 0));
  const off = t.ctts ? t.ctts.flatMap(([c, o]) => Array<number>(c).fill(o)) : dts.map(() => 0);
  const cts = dts.map((d, k) => d + off[k]);
  const key = dts.map((_, k) => (t.stss ? t.stss.includes(k + 1) : true));
  const where: number[] = [];
  let k = 0;
  for (let chunk = 1; chunk <= offsets.length; chunk++) {
    const run = t.stsc.filter(([f]) => f <= chunk).pop()!;
    let at = offsets[chunk - 1];
    for (let j = 0; j < run[1]; j++) {
      where.push(at);
      at += t.sizes[k++];
    }
  }
  let shift = 0;
  let shown = (_c: number, _d: number) => true;
  if (t.edits) {
    const gap = t.edits.filter(([, m]) => m === -1).reduce((n, [s]) => n + s, 0);
    let delay = 0;
    while (delay * movieTs < gap * ts) delay++;
    const [seg, m] = t.edits[t.edits.length - 1];
    shift = delay - m;
    // On at some time in the edit: starts before its end, and at or after its start or lasting past it.
    shown = (c, d) => (c >= m || c + d > m) && (seg === 0 || (c - m) * movieTs < seg * ts);
  }
  return dts.map((d, k) => ({ dts: d, cts: cts[k], pts: cts[k] + shift, duration: durations[k], offset: where[k], size: t.sizes[k], key: key[k], shown: shown(cts[k], durations[k]) }));
}

test("seeded (2026): 300 random files agree with a simple model sample by sample", async () => {
  const rand = mulberry32(2026);
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const runs = (count: number, value: () => number): [number, number][] => {
    const out: [number, number][] = [];
    for (let left = count; left > 0; ) {
      const c = int(1, left);
      out.push([c, value()]);
      left -= c;
    }
    return out;
  };
  for (let n = 0; n < 300; n++) {
    const count = int(1, 40);
    const stts = runs(count, () => int(0, 5000));
    const ctts = rand() < 0.6 ? runs(count, () => int(-2000, 6000)) : undefined;
    const sizes = Array.from({ length: count }, () => int(0, 50));
    // Samples per chunk (now and then an empty chunk), then runs of equal counts, each chunk anywhere in the file's first 200 bytes.
    const perChunk: number[] = [];
    for (let left = count; left > 0; ) {
      const c = rand() < 0.1 ? 0 : int(1, Math.min(6, left));
      perChunk.push(c);
      left -= c;
    }
    const stsc: [number, number, number][] = [];
    perChunk.forEach((c, i) => (stsc.length === 0 || stsc[stsc.length - 1][1] !== c) && stsc.push([i + 1, c, 1]));
    const chunkOffsets = perChunk.map(() => int(0, 200));
    const stss = rand() < 0.5 ? undefined : Array.from({ length: count }, (_, k) => k + 1).filter(() => rand() < 0.3);
    const timescale = [1000, 15360, 90000, 48000, 30000][int(0, 4)];
    const movieTimescale = [1000, 600, 90000, timescale][int(0, 3)];
    const spec: TrackSpec = { stts, ctts, cttsVersion: 1, sizes, stsc, chunkOffsets, stss, timescale, stz2: rand() < 0.2 ? 16 : undefined, co64: rand() < 0.3 };
    // An edit list about half the time: gaps, then one media edit inside the media.
    const plain = model(spec, movieTimescale);
    const end = Math.max(...plain.map((s) => s.cts + s.duration));
    if (rand() < 0.5 && end > 0) {
      const m = int(0, end - 1);
      // The longest segment allowed: m × mts + seg × ts ≤ end × mts + ts.
      const maxSeg = Math.floor(((end - m) * movieTimescale + timescale) / timescale);
      const edits: [number, number, number][] = [];
      for (let g = int(0, 2); g > 0; g--) edits.push([int(1, 2000), -1, 0x10000]);
      edits.push([rand() < 0.15 ? 0 : int(1, maxSeg), m, 0x10000]);
      spec.edits = edits;
    }
    const t = (await read(buildMp4({ movieTimescale, tracks: [spec], after: [box("free", zeros(600))] }))).tracks[0];
    assert.deepEqual(samples(t), model(spec, movieTimescale), `case ${n}: ${JSON.stringify(spec)}`);
  }
});

// ------------------------------------------------------- breaks: one per refusal

async function refuses(bytes: Uint8Array | Promise<unknown>, code: VideoErrorCode, message?: RegExp): Promise<void> {
  const run = bytes instanceof Uint8Array ? read(bytes) : bytes;
  await assert.rejects(run, (e: unknown) => {
    assert.ok(e instanceof VideoError, String(e));
    assert.equal(e.code, code, e.message);
    if (message) assert.match(e.message, message);
    return true;
  });
}
const file = (over: Partial<TrackSpec> = {}, f: Partial<FileSpec> = {}) => buildMp4({ tracks: [video(over)], ...f });

/** Changes the 32-bit field `skip` bytes into the body of the first box of a type. */
function poke(bytes: Uint8Array, type: string, skip: number, value: number): Uint8Array {
  const out = bytes.slice();
  out.set(be(4, value), find(out, type) + 8 + skip);
  return out;
}

test("break: not an MP4 at all (empty, a PNG, text) is refused as not-mp4", async () => {
  await refuses(new Uint8Array(0), "mp4-not-mp4", /empty/);
  await refuses(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]), "mp4-not-mp4", /doesn't start with an MP4 box/);
  // Junk after a valid file: the bytes there aren't a box.
  await refuses(concat(tiny, u32(16), Uint8Array.from([1, 2, 3, 4]), zeros(8)), "mp4-not-mp4", new RegExp(`isn't a whole MP4 or MOV video: the bytes at ${tiny.length} aren't an MP4 box`));
});

test("break: each box the reader needs, cut short, is refused as box-short", async () => {
  // Cut 4 bytes from the end of each box's body (moving every size above it),
  // the file stays well formed around it; the reader must notice.
  for (const type of ["mvhd", "tkhd", "elst", "mdhd", "hdlr", "stts", "ctts", "stss", "stsc", "stsz", "stco", "ftyp"]) {
    const full = file({ edits: [[300, 0, 0x10000]], ctts: [[3, 0]], stss: [1] });
    const cutAt = find(full, type);
    const size = new DataView(full.buffer).getUint32(cutAt);
    // ftyp: keep 8 bytes of body so the major brand fits but the minor version doesn't.
    const cut = type === "ftyp" ? size - 8 - 6 : 4;
    await refuses(shrink(full, cutAt, cut), "mp4-box-short", new RegExp(`"${type}" box at byte ${cutAt} is cut short`));
  }
  // The co64 and stz2 forms, and the sample entries.
  await refuses(shrinkType(file({ co64: true }), "co64"), "mp4-box-short");
  await refuses(shrinkType(file({ stz2: 8 }), "stz2"), "mp4-box-short");
  // (The sample entries without their codec settings boxes, so the cut lands in the fixed fields; F1c2's boxes are cut in their own test.)
  await refuses(shrinkType(file({ config: [] }), "avc1"), "mp4-box-short", /"avc1" box/);
  await refuses(shrinkType(file({ handler: "soun", codec: "mp4a", config: [] }), "mp4a"), "mp4-box-short", /"mp4a" box/);
  await refuses(shrinkType(file({ handler: "soun", codec: "mp4a", soundVersion: 1, config: [] }), "mp4a"), "mp4-box-short");
  await refuses(shrinkType(file({ handler: "soun", codec: "mp4a", soundVersion: 2, config: [] }), "mp4a"), "mp4-box-short");
  // A table whose entry count says more than it holds.
  await refuses(poke(file(), "stts", 4, 2), "mp4-box-short", /lists 2 entries of 8 bytes and holds 8 bytes/);
  await refuses(poke(file(), "stsz", 8, 4), "mp4-box-short");
  // A box header cut short at the end of the file: 6 bytes left.
  await refuses(concat(tiny, zeros(6)), "mp4-box-short", /header needs 8 bytes and 6 are left/);
  // A 64-bit size cut short: size 1 then only 4 more bytes.
  await refuses(concat(tiny, u32(1), cc("free"), zeros(4)), "mp4-box-short", /64-bit size needs 16 header bytes and 12 are left/);
});

/** Shortens the box at `at` by `cut` bytes from its end, fixing the sizes of every box around it. */
function shrink(bytes: Uint8Array, at: number, cut: number): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const out = concat(bytes.subarray(0, at + view.getUint32(at) - cut), bytes.subarray(at + view.getUint32(at)));
  const o = new DataView(out.buffer);
  o.setUint32(at, view.getUint32(at) - cut);
  // Every box that holds `at` (walk from the top, by headers).
  const walk = (start: number, end: number) => {
    for (let p = start; p < end; ) {
      const size = view.getUint32(p);
      if (p < at && at < p + size) {
        o.setUint32(p, size - cut);
        const type = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
        const into = type === "stsd" || type === "dref" ? 16 : 8;
        walk(p + into, p + size);
      }
      p += size;
    }
  };
  walk(0, bytes.length);
  return out;
}
const shrinkType = (bytes: Uint8Array, type: string) => shrink(bytes, find(bytes, type), 4);

test("break: a size field pointing past the end, or smaller than its header, is refused as box-size", async () => {
  // mdat's size made 1000 bytes larger: past the end of the file.
  const big = tiny.slice();
  new DataView(big.buffer).setUint32(20, 26 + 1000);
  await refuses(big, "mp4-box-size", /"mdat" box at byte 20 says it is 1026 bytes long, past the end/);
  // A 64-bit size past the end.
  await refuses(concat(tiny, u32(1), cc("free"), u64(10_000)), "mp4-box-size", /says it is 10000 bytes long/);
  // A child box running past its parent's end: stco, the last box in stbl, 4 bytes longer than stbl leaves.
  const child = poke(tiny, "stco", -8, 20 + 4);
  await refuses(child, "mp4-box-size", new RegExp(`"stco" box at byte ${find(tiny, "stco")} says it is 24 bytes long, past the end of the space it is in \\(20 bytes left\\)`));
  // Size 4: smaller than its own header. A 64-bit size of 8, smaller than its 16-byte header.
  await refuses(concat(tiny, u32(4), cc("free")), "mp4-box-size", /shorter than its own 8-byte header/);
  await refuses(concat(tiny, u32(1), cc("free"), u64(8)), "mp4-box-size", /shorter than its own 16-byte header/);
});

test("size 0 means to the end: a last mdat of size 0 reads", async () => {
  // A file whose last box is mdat with size 0 (as some cameras write while recording).
  const moovFirst = buildMp4({ tracks: [video({ chunkOffsets: [0] })] });
  const moovAt = find(moovFirst, "moov");
  const moov = moovFirst.subarray(moovAt);
  const head = box("ftyp", cc("isom"), u32(0));
  const dataAt = head.length + moov.length + 8;
  const fixed = poke(moov.slice(), "stco", 8, dataAt);
  const whole = concat(head, fixed, u32(0), cc("mdat"), zeros(18));
  const t = (await read(whole)).tracks[0];
  assert.deepEqual(samples(t).map((s) => s.offset), [dataAt, dataAt + 5, dataAt + 11]);
});

test("break: a box the file needs is missing (moov, mvhd, tkhd, mdia, mdhd, hdlr, minf, stbl, stsd, stts, stsz, stsc, stco)", async () => {
  await refuses(concat(box("ftyp", cc("isom"), u32(0)), box("mdat", zeros(10))), "mp4-box-missing", /no movie box \(moov\)/);
  for (const type of ["mvhd", "tkhd", "mdia", "mdhd", "hdlr", "minf", "stbl", "stsd", "stts", "stsz", "stsc", "stco"]) {
    // Rename the box to "skip" so it is ignored as unknown.
    const out = file();
    out.set(cc("skip"), find(out, type) + 4);
    await refuses(out, "mp4-box-missing", new RegExp(`no "${type}" box`));
  }
});

test("break: two boxes where there should be one are refused as box-duplicate", async () => {
  await refuses(concat(tiny, tiny.subarray(46)), "mp4-box-duplicate", /2 "moov" boxes/);
  await refuses(concat(tiny, box("ftyp", cc("isom"), u32(0))), "mp4-box-duplicate", /2 "ftyp" boxes/);
  // stz2 beside stsz, co64 beside stco: rename stco to co64 and add a real stco by duplicating... simpler: a file with both.
  const both = file();
  const stsz = find(both, "stsz");
  const stszBox = both.slice(stsz, stsz + new DataView(both.buffer).getUint32(stsz));
  stszBox.set(cc("stz2"), 4);
  await refuses(insertInto(both, "stbl", stszBox), "mp4-box-duplicate", /both an "stsz" and a "stz2"/);
  const stco = find(both, "stco");
  const coBox = both.slice(stco, stco + new DataView(both.buffer).getUint32(stco));
  coBox.set(cc("co64"), 4);
  await refuses(insertInto(both, "stbl", coBox), "mp4-box-duplicate", /both an "stco" and a "co64"/);
  await refuses(insertInto(file(), "stbl", full("stts", 0, 0, u32(0))), "mp4-box-duplicate", /2 "stts" boxes/);
});

/** Adds a box at the end of the first box of a type, fixing the sizes of every box around it. */
function insertInto(bytes: Uint8Array, type: string, extra: Uint8Array): Uint8Array {
  const at = find(bytes, type);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const end = at + view.getUint32(at);
  const out = concat(bytes.subarray(0, end), extra, bytes.subarray(end));
  const o = new DataView(out.buffer);
  const walk = (start: number, stop: number) => {
    for (let p = start; p < stop; ) {
      const size = view.getUint32(p);
      if (p <= at && at < p + size) {
        o.setUint32(p, size + extra.length);
        const t = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
        if (p !== at) walk(p + (t === "stsd" || t === "dref" ? 16 : 8), p + size);
      }
      p += size;
    }
  };
  walk(0, bytes.length);
  return out;
}

test("break: a movie box over the limit is refused before it is read", async () => {
  // A source claiming a moov of MAX_MOOV_BYTES + 1: only its header is read.
  const size = 8 + MAX_MOOV_BYTES + 1;
  const asked: number[] = [];
  const source: ByteSource = {
    size,
    read: async (o, n) => (asked.push(n), o === 0 ? concat(u32(size), cc("moov"), zeros(n - 8)) : zeros(n)),
  };
  await refuses(readMp4(source), "mp4-moov-limit");
  assert.deepEqual(asked, [16]);
});

test("break: a fragment (moof) in a file whose movie box doesn't say it has fragments is refused (F1c2 reads fragmented files)", async () => {
  await refuses(concat(tiny, box("moof", full("mfhd", 0, 0, u32(1)))), "mp4-fragment", /no mvex box/);
});

test("break: a zero timescale, movie or track, is refused", async () => {
  await refuses(file({}, { movieTimescale: 0 }), "mp4-zero-timescale", /movie box gives a timescale of 0/);
  await refuses(file({ timescale: 0 }), "mp4-zero-timescale", /Track 1 gives a timescale of 0/);
});

test("break: sample tables that disagree on the count are refused as sample-count", async () => {
  // stts covers 2 or 4 samples where stsz lists 3.
  await refuses(file({ stts: [[2, 100]] }), "mp4-sample-count", /time-to-sample table covers 2 samples and the size table lists 3/);
  await refuses(file({ stts: [[4, 100]], chunkOffsets: [28] }), "mp4-sample-count", /covers 4 samples/);
  // ctts covers 2.
  await refuses(file({ ctts: [[2, 0]] }), "mp4-sample-count", /composition offset table covers 2 samples/);
  // stss names sample 4 of 3, or sample 0.
  await refuses(file({ stss: [1, 4] }), "mp4-sample-count", /keyframe table names sample 4 and there are 3/);
  await refuses(file({ stss: [0] }), "mp4-sample-count", /names sample 0/);
  // stsc places 4 (2 chunks of 2) or 2.
  await refuses(file({ stsc: [[1, 2, 1]], chunkOffsets: [28, 40] }), "mp4-sample-count", /places 4 samples and the size table lists 3/);
  await refuses(file({ stsc: [[1, 2, 1]], chunkOffsets: [28] }), "mp4-sample-count", /places 2 samples/);
  // Runs that don't start at chunk 1, go backwards, or start past the last chunk.
  await refuses(file({ stsc: [[2, 3, 1]], chunkOffsets: [28, 28] }), "mp4-sample-count", /start at chunk 2 after none/);
  await refuses(file({ stsc: [[1, 1, 1], [1, 2, 1]], chunkOffsets: [28, 33] }), "mp4-sample-count", /start at chunk 1 after chunk 1/);
  await refuses(file({ stsc: [[1, 1, 1], [3, 2, 1]], chunkOffsets: [28, 33] }), "mp4-sample-count", /starts a run at chunk 3 and there are 2 chunks/);
  // Samples but no runs at all.
  await refuses(file({ stsc: [], chunkOffsets: [] }), "mp4-sample-count", /places 0 samples/);
});

test("break: more samples than the limit is refused before the tables are made", async () => {
  // One size for all, so the table is tiny but the count is MAX_SAMPLES + 1.
  await refuses(poke(file({ constantSize: true, sizes: [1, 1, 1] }), "stsz", 8, MAX_SAMPLES + 1), "mp4-too-many-samples", new RegExp(`${MAX_SAMPLES + 1} samples`));
  await refuses(poke(file({ stz2: 8 }), "stz2", 8, MAX_SAMPLES + 1), "mp4-too-many-samples");
});

test("break: a chunk offset or a sample past the end of the file is refused as chunk-offset", async () => {
  const f = file();
  await refuses(poke(f, "stco", 8, f.length), "mp4-chunk-offset", /sample 1 lies at bytes \d+ to \d+, past the end/);
  // The last sample's last byte one past the end.
  await refuses(poke(f, "stco", 8, f.length - 17), "mp4-chunk-offset", /sample 3 lies/);
  // Exactly at the end is fine.
  const at = f.length - 18;
  assert.equal(mp4Sample((await read(poke(f, "stco", 8, at))).tracks[0], 2).offset, at + 11);
  // A 64-bit offset past 2^53.
  await refuses(file({ co64: true, chunkOffsets: [2 ** 60] }), "mp4-chunk-offset");
});

test("break: edit lists of other forms are refused as edit-list-form", async () => {
  await refuses(file({ edits: [[100, 0, 0x10000], [100, 200, 0x10000]] }), "mp4-edit-list-form", /more than one piece of media/);
  await refuses(file({ edits: [[100, 0, 0x10000], [100, -1, 0x10000]] }), "mp4-edit-list-form", /more than one piece of media/);
  await refuses(file({ edits: [[100, -1, 0x10000]] }), "mp4-edit-list-form", /only gaps/);
  await refuses(file({ edits: [[100, 0, 0]] }), "mp4-edit-list-form", /holds a frame still/);
  await refuses(file({ edits: [[100, 0, 0x20000]] }), "mp4-edit-list-form", /another speed/);
  await refuses(file({ edits: [[100, 0, 0x10001]] }), "mp4-edit-list-form", /another speed/);
  // An empty edit list (an elst with no entries) reads as none.
  assert.equal((await one({ edits: [] })).shift, 0);
});

test("break: an edit list longer than the media is refused as edit-list-length", async () => {
  // Media 0-300 at 1000 ticks a second, movie 1000: one movie tick of rounding allowed, 301 ok, 302 not.
  assert.equal((await one({ edits: [[301, 0, 0x10000]] })).shownTo, 301);
  await refuses(file({ edits: [[302, 0, 0x10000]] }), "mp4-edit-list-length", /asks for 302 movie ticks from media time 0; the media ends at 300/);
  // Starting at the media's end: nothing to show.
  await refuses(file({ edits: [[1, 300, 0x10000]] }), "mp4-edit-list-length");
  await refuses(file({ edits: [[0, 300, 0x10000]] }), "mp4-edit-list-length");
});

test("break: edit times past exact whole numbers are refused as time-range", async () => {
  await refuses(file({ edits: [[2 ** 60, -1, 0x10000], [100, 0, 0x10000]], elstVersion: 1 }), "time-range", /gap/);
  await refuses(file({ edits: [[2 ** 60, 0, 0x10000]], elstVersion: 1 }), "time-range");
  await refuses(file({ edits: [[100, -5, 0x10000]] }), "time-range", /media time -5/);
});

test("break: durations past 2^53 ticks are refused as time-range", async () => {
  // 2^22 + 1 samples of size 1 in one chunk, each 2^32 − 1 ticks long: the sum passes 2^53.
  const n = 2 ** 22 + 1;
  // An mdat of n bytes after the movie box, so the chunk's n 1-byte samples
  // fit in the file (else it is refused before its times are added up).
  const f = file({ stts: [[n, 0xffffffff]], sizes: [1, 1, 1], constantSize: true, stsc: [[1, n, 1]], chunkOffsets: [28] }, { after: [box("mdat", zeros(n))] });
  await refuses(poke(f, "stsz", 8, n), "time-range", /largest exact whole number/);
});

test("break: missing or switching sample descriptions are refused as sample-descriptions", async () => {
  await refuses(poke(file(), "stsd", 4, 0), "mp4-sample-descriptions", /no sample description/);
  await refuses(file({ stsc: [[1, 3, 2]] }), "mp4-sample-descriptions", /use sample description 2, and there is 1/);
  await refuses(file({ stsc: [[1, 3, 0]] }), "mp4-sample-descriptions", /use sample description 0/);
  // Two descriptions, samples switching to the second.
  const two = poke(insertInto(file({ stsc: [[1, 1, 1], [2, 2, 2]], chunkOffsets: [28, 33] }), "stsd", box("avc1", zeros(78))), "stsd", 4, 2);
  await refuses(two, "mp4-sample-descriptions", /switches between sample descriptions/);
  // A data reference that isn't there.
  const ref = file();
  ref.set(u16(2), find(ref, "avc1") + 8 + 6);
  await refuses(ref, "mp4-sample-descriptions", /data reference 2, and there are 1/);
});

test("break: samples kept in another file are refused as external-data", async () => {
  await refuses(file({ drefFlags: 0 }), "mp4-external-data");
});

test("break: a stretched, mirrored or slanted display matrix on a video track is refused", async () => {
  const U = 0x10000;
  for (const m of [[-U, 0, 0, U], [2 * U, 0, 0, 2 * U], [46341, 46341, -46341, 46341], [U, 0, 1, U]]) {
    await refuses(file({ matrix: [m[0], m[1], 0, m[2], m[3], 0, 0, 0, 0x40000000] }), "mp4-display-matrix", /Track 1 asks for its picture to be shown stretched, mirrored or turned/);
  }
});

test("break: a field the format doesn't allow is refused as bad-field", async () => {
  const f = file({ stz2: 8 });
  f[find(f, "stz2") + 8 + 7] = 12;
  await refuses(f, "mp4-bad-field", /12 bits each/);
  for (const rate of [NaN, -1, 0, 2 ** 33]) {
    // QuickTime PCM ("lpcm"), which has no codec settings: the rate is the entry's.
    const a = file({ handler: "soun", codec: "lpcm", soundVersion: 2 });
    new DataView(a.buffer).setFloat64(find(a, "lpcm") + 8 + 32, rate);
    await refuses(a, "mp4-bad-field", new RegExp(`audio sample rate of ${rate}`));
  }
});

// The helpers above must build what they say: a file built with no change reads.
test("the test builder's plain files read without refusal", async () => {
  const plain: Mp4File = await read(file({ edits: [[300, 0, 0x10000]], ctts: [[3, 0]], stss: [1] }));
  assert.equal(plain.tracks[0].samples.count, 3);
  assert.equal((await read(insertInto(file(), "stbl", box("sgpd", zeros(8))))).tracks[0].samples.count, 3);
});

// ---------------------------------------- found by the mutation check (Stryker)

const exactly = (code: VideoErrorCode, message: string) => (e: unknown) => {
  assert.ok(e instanceof VideoError, String(e));
  assert.deepEqual([e.code, e.message], [code, message]);
  return true;
};

test("reads stay inside the file: headers of boxes shorter than 16 bytes, and the whole ftyp and moov", async () => {
  const f = concat(tiny, box("free"));
  const asked: [number, number][] = [];
  const source: ByteSource = {
    size: f.length,
    read: async (o, n) => {
      assert.ok(o >= 0 && n >= 0 && o + n <= f.length, `read ${o} + ${n} of ${f.length}`);
      asked.push([o, n]);
      return f.subarray(o, o + n);
    },
  };
  await readMp4(source);
  assert.deepEqual(asked, [[0, 16], [20, 16], [46, 16], [tiny.length, 8], [0, 20], [46, tiny.length - 46]]);
  // With a box before ftyp, ftyp and moov start later: still read exactly.
  const later = concat(box("free"), tiny);
  const moved: [number, number][] = [];
  await readMp4({ size: later.length, read: async (o, n) => (assert.ok(o + n <= later.length), moved.push([o, n]), later.subarray(o, o + n)) });
  assert.deepEqual(moved.slice(-2), [[8, 20], [54, tiny.length - 46]]);
});

test("box types at the top: space to tilde are box types, anything else isn't", async () => {
  // Unknown top-level boxes named with a space and with tildes are skipped.
  assert.equal((await read(concat(tiny, box("ab c"), box("~~~~")))).tracks.length, 1);
  for (const bad of [0x1f, 0x7f]) {
    await assert.rejects(read(concat(tiny, u32(8), Uint8Array.from([0x61, 0x62, 0x63, bad])), zeros(0)), exactly("mp4-not-mp4", `This file isn't a whole MP4 or MOV video: the bytes at ${tiny.length} aren't an MP4 box.`));
  }
  // Exactly 8 bytes left, not a box type: still not-mp4 (not a size error).
  await assert.rejects(read(concat(tiny, u32(8), Uint8Array.from([1, 2, 3, 4]))), exactly("mp4-not-mp4", `This file isn't a whole MP4 or MOV video: the bytes at ${tiny.length} aren't an MP4 box.`));
});

test("refusals name where they are: file, movie box, track's edits, media, data references, sample tables", async () => {
  await assert.rejects(read(concat(tiny, box("ftyp", cc("isom"), u32(0)))), exactly("mp4-box-duplicate", 'The file has 2 "ftyp" boxes where there should be one.'));
  await assert.rejects(read(concat(tiny, tiny.subarray(46))), exactly("mp4-box-duplicate", 'The file has 2 "moov" boxes where there should be one.'));
  const where: Record<string, string> = { mvhd: "movie box", tkhd: "track 1", mdia: "track 1", mdhd: "track 1's media", hdlr: "track 1's media", minf: "track 1's media", stbl: "track 1's media", stsd: "track 1's sample tables", stts: "track 1's sample tables", stsc: "track 1's sample tables" };
  for (const [type, place] of Object.entries(where)) {
    const out = file();
    out.set(cc("skip"), find(out, type) + 4);
    await assert.rejects(read(out), exactly("mp4-box-missing", `The ${place} has no "${type}" box, which it needs.`));
  }
  for (const [type, place] of [["stsz", "Track 1's sample tables have no \"stsz\" box"], ["stco", "Track 1's sample tables have no \"stco\" box"]]) {
    const out = file();
    out.set(cc("skip"), find(out, type) + 4);
    await assert.rejects(read(out), exactly("mp4-box-missing", `${place}, which they need.`));
  }
  await assert.rejects(read(insertInto(file({ edits: [[300, 0, 0x10000]] }), "edts", full("elst", 0, 0, u32(0)))), exactly("mp4-box-duplicate", `The track 1's edits has 2 "elst" boxes where there should be one.`));
  await assert.rejects(read(insertInto(file(), "minf", box("dinf"))), exactly("mp4-box-duplicate", `The track 1's media has 2 "dinf" boxes where there should be one.`));
  await assert.rejects(read(insertInto(file(), "dinf", full("dref", 0, 0, u32(0)))), exactly("mp4-box-duplicate", `The track 1's data references has 2 "dref" boxes where there should be one.`));
  await assert.rejects(read(insertInto(file({ edits: [[300, 0, 0x10000]] }), "trak", box("edts"))), exactly("mp4-box-duplicate", `The track 1 has 2 "edts" boxes where there should be one.`));
});

test("the movie box limit: exactly MAX_MOOV_BYTES is read, one more is refused with its size", async () => {
  // An 8-byte free box, then a moov of the given size.
  const at = (size: number) => {
    const asked: number[] = [];
    const source: ByteSource = {
      size: 8 + size,
      read: async (o, n) => (asked.push(n), o === 0 ? concat(box("free"), zeros(n - 8)) : o === 8 && n === 16 ? concat(u32(size), cc("moov"), zeros(8)) : zeros(n)),
    };
    return { asked, source };
  };
  const ok = at(MAX_MOOV_BYTES);
  // Read whole, then refused for what's inside (all zeros: a box of size 0 to the end, type "\0\0\0\0", no mvhd).
  await assert.rejects(readMp4(ok.source), exactly("mp4-box-missing", 'The movie box has no "mvhd" box, which it needs.'));
  assert.deepEqual(ok.asked, [16, 16, MAX_MOOV_BYTES]);
  const over = at(MAX_MOOV_BYTES + 1);
  await assert.rejects(readMp4(over.source), exactly("mp4-moov-limit", `This file's movie box is ${MAX_MOOV_BYTES + 1} bytes, more than the ${MAX_MOOV_BYTES} read.`));
});

test("version 1 headers (64-bit times) in mvhd, tkhd, mdhd and elst read the same as version 0", async () => {
  const v0 = await read(file({ edits: [[300, 0, 0x10000]], mdhdDuration: 300 }));
  const v1 = await read(file({ edits: [[300, 0, 0x10000]], elstVersion: 1, v1: true, mdhdDuration: 2 ** 40 }, { mvhdV1: true }));
  assert.deepEqual(samples(v1.tracks[0]), samples(v0.tracks[0]));
  assert.deepEqual([v1.movieTimescale, v1.movieDuration, v1.tracks[0].id, v1.tracks[0].mediaDuration, v1.tracks[0].rotation], [1000, 300, 1, 2 ** 40, 0]);
  assert.deepEqual(v1.tracks[0].edits, v0.tracks[0].edits);
  // A version 1 edit list's entries are 20 bytes: one cut to 12 is short.
  const f = file({ edits: [[300, 0, 0x10000]], elstVersion: 1 });
  await assert.rejects(read(shrink(f, find(f, "elst"), 8)), exactly("mp4-box-short", `The "elst" box at byte ${find(f, "elst")} is cut short: it lists 1 entries of 20 bytes and holds 12 bytes.`));
  // A version 1 track header with a turned matrix: the matrix is found after the longer times.
  const U = 0x10000;
  assert.equal((await one({ v1: true, matrix: [0, U, 0, -U, 0, 0, 0, 0, 0x40000000] })).rotation, 90);
});

test("display matrix: each of a, b, c, d is checked", async () => {
  const U = 0x10000;
  for (const [a, b, c, d] of [[U, 0, 0, -U], [U, 1, 0, U], [U, 0, 1, U], [U, 0, 0, U + 1], [U + 1, 0, 0, U], [0, U, -U, 1], [0, U, 1 - U, 0], [0, U + 1, -U, 0], [1, U, -U, 0]]) {
    await assert.rejects(one({ matrix: [a, b, 0, c, d, 0, 0, 0, 0x40000000] }), exactly("mp4-display-matrix", "Track 1 asks for its picture to be shown stretched, mirrored or turned by other than a right angle, which isn't supported."));
  }
});

test("QuickTime version 2 audio rate: whole numbers from 1 to 2^32 − 1", async () => {
  const at = async (rate: number) => {
    // QuickTime PCM ("lpcm"), which has no codec settings: the rate is the entry's.
    const a = file({ handler: "soun", codec: "lpcm", soundVersion: 2 });
    new DataView(a.buffer).setFloat64(find(a, "lpcm") + 8 + 32, rate);
    return (await read(a)).tracks[0].sampleRate;
  };
  assert.equal(await at(1), 1);
  assert.equal(await at(0xffffffff), 0xffffffff);
  for (const rate of [2 ** 32, 44100.5, 0.5]) await assert.rejects(at(rate), exactly("mp4-bad-field", `Track 1 gives an audio sample rate of ${rate}.`));
});

test("data references: the entry count and the entries listed must both reach the samples' reference", async () => {
  // dref says 2 entries but lists 1; the sample entry points at 2.
  const f = file({ drefCount: 2 });
  f.set(u16(2), find(f, "avc1") + 8 + 6);
  await assert.rejects(read(f), exactly("mp4-sample-descriptions", "Track 1's samples point to data reference 2, and there are 1."));
  // dref says 0 entries but lists 1; the sample entry points at 1.
  await assert.rejects(read(file({ drefCount: 0 })), exactly("mp4-sample-descriptions", "Track 1's samples point to data reference 1, and there are 0."));
});

test("sample count limit: exactly MAX_SAMPLES is not refused as too many", async () => {
  await assert.rejects(read(poke(file({ constantSize: true, sizes: [1, 1, 1] }), "stsz", 8, MAX_SAMPLES)), exactly("mp4-sample-count", `Track 1's sample tables disagree: the time-to-sample table covers 3 samples and the size table lists ${MAX_SAMPLES}.`));
  await assert.rejects(read(poke(file({ constantSize: true, sizes: [1, 1, 1] }), "stsz", 8, MAX_SAMPLES + 1)), exactly("mp4-too-many-samples", `Track 1 has ${MAX_SAMPLES + 1} samples, more than the ${MAX_SAMPLES} (24 hours at 240 frames a second) read.`));
});

test("exact messages: a cut-short co64, a description out of range, a sample past the end", async () => {
  const f = file({ co64: true, stsc: [[1, 1, 1]], chunkOffsets: [32, 37, 43] });
  await assert.rejects(read(shrink(f, find(f, "co64"), 4)), exactly("mp4-box-short", `The "co64" box at byte ${find(f, "co64")} is cut short: it lists 3 entries of 8 bytes and holds 20 bytes.`));
  const two = poke(insertInto(file({ stsc: [[1, 3, 3]] }), "stsd", box("avc1", zeros(78))), "stsd", 4, 2);
  await assert.rejects(read(two), exactly("mp4-sample-descriptions", "Track 1's samples use sample description 3, and there are 2."));
  await assert.rejects(read(file({ stsc: [[1, 3, 2]] })), exactly("mp4-sample-descriptions", "Track 1's samples use sample description 2, and there is 1."));
  const g = file();
  await assert.rejects(read(poke(g, "stco", 8, g.length - 17)), exactly("mp4-chunk-offset", `Track 1's sample 3 lies at bytes ${g.length - 6} to ${g.length + 1}, past the end of the ${g.length}-byte file. The file may be cut short.`));
});

test("edit list end with a start part way: media time counts, in whole numbers", async () => {
  // Media 0-300, ts = mts = 1000: from media time 100, 201 movie ticks end at 301 (one tick allowed), 202 at 302.
  assert.equal((await one({ edits: [[201, 100, 0x10000]] })).shownTo, 301);
  await assert.rejects(one({ edits: [[202, 100, 0x10000]] }), exactly("mp4-edit-list-length", "Track 1's edit list runs past the end of its media (it asks for 202 movie ticks from media time 100; the media ends at 300)."));
  // An empty track may have an edit list from 0 to the end.
  assert.equal((await one({ stts: [], sizes: [], stsc: [], edits: [[0, 0, 0x10000]] })).samples.count, 0);
});

test("edit list times: every pts must stay an exact whole number", async () => {
  // Movie and track at 1 tick a second, media 0-300: a gap of 2^53 − 1 − 299 puts the last end exactly at 2^53 − 1.
  const top = Number.MAX_SAFE_INTEGER - 300;
  const ok = await one({ timescale: 1, edits: [[top, -1, 0x10000], [0, 0, 0x10000]], elstVersion: 1 }, { movieTimescale: 1 });
  assert.equal(mp4Sample(ok, 2).pts + 100, Number.MAX_SAFE_INTEGER);
  await assert.rejects(one({ timescale: 1, edits: [[top + 1, -1, 0x10000], [0, 0, 0x10000]], elstVersion: 1 }, { movieTimescale: 1 }), exactly("time-range", "Track 1's edit list moves its times past the largest exact whole number."));
  // Below −(2^53 − 1). The media: sample 1 at dts 0 shown 2^31 ticks early (offset −2^31), then runs up to
  // the last sample at dts D = 2^53 − 1 − 2^31 − 10, shown 2^31 − 1 late and 1 tick long, so the media ends at
  // D + 2^31 = 2^53 − 1 − 10. An edit from m = that end − 1 gives shift −m, and sample 1's pts −2^31 − m is below
  // −(2^53 − 1); without the early first sample the earliest pts is −m, inside.
  const MAX = Number.MAX_SAFE_INTEGER;
  const far = (D: number, firstOffset: number, m: number) => {
    const q = Math.floor(D / 0xffffffff);
    const r = D - q * 0xffffffff;
    const n = q + 2;
    const f = file({ stts: [[q, 0xffffffff], [1, r], [1, 1]], sizes: [1, 1, 1], constantSize: true, stsc: [[1, n, 1]], chunkOffsets: [0], ctts: [[1, firstOffset], [q, 0], [1, 2 ** 31 - 1]], cttsVersion: 1, edits: m < 0 ? undefined : [[1, m, 0x10000]], elstVersion: 1 }, { after: [box("free", zeros(n))] });
    return read(poke(f, "stsz", 8, n));
  };
  const D = MAX - 2 ** 31 - 10;
  const end = D + 2 ** 31;
  await assert.rejects(far(D, -(2 ** 31), end - 1), exactly("time-range", "Track 1's edit list moves its times past the largest exact whole number."));
  // The boundary: an earliest pts of exactly −(2^53 − 1) is allowed, one less is not.
  assert.equal(mp4Sample((await far(D, -(2 ** 31), MAX - 2 ** 31)).tracks[0], 0).pts, -MAX);
  await assert.rejects(far(D, -(2 ** 31), MAX - 2 ** 31 + 1), exactly("time-range", "Track 1's edit list moves its times past the largest exact whole number."));
  const inside = (await far(D, 0, end - 1)).tracks[0];
  assert.equal(mp4Sample(inside, 0).pts, -(end - 1));
  assert.equal(mp4Sample(inside, inside.samples.count - 1).pts + 1, 1);
  // With no edit list, a positive offset carrying the last sample's end past 2^53 − 1 is refused by the tables.
  const past = MAX - 2 ** 31 + 1;
  await assert.rejects(far(past, 0, -1), exactly("time-range", "Track 1's times run past the largest exact whole number."));
  assert.equal(mp4Sample((await far(past - 1, 0, -1)).tracks[0], 0).pts, 0);
});

test("break: a constant-size chunk bigger than the file is refused before its samples are made (merge review D4)", async () => {
  // 612 bytes or so claiming MAX_SAMPLES samples of 1 byte in one chunk:
  // its tables agree, so before this check the reader made every sample's
  // arrays (about 29 bytes each, 600 MB) and only then found the first one
  // past the end. One chunk's samples lie one after another from its offset
  // (never below 0), so k samples of c bytes need k × c ≤ the file's size.
  const n = MAX_SAMPLES;
  const f = poke(file({ stts: [[n, 1]], sizes: [1, 1, 1], constantSize: true, stsc: [[1, n, 1]], chunkOffsets: [28] }), "stsz", 8, n);
  assert.ok(f.length < 1024, String(f.length));
  await refuses(f, "mp4-chunk-offset", new RegExp(`puts ${n} samples of 1 bytes in one chunk, more than the whole ${f.length}-byte file holds`));
  // At the edge: as many 1-byte samples as the file has bytes, in one chunk
  // at offset 0, end exactly at the file's end and read (media data is
  // never read, so the bytes being the file's own header doesn't matter);
  // one more is refused by this check. The two files are the same size:
  // only the counts differ.
  const at = (k: number) => poke(file({ stts: [[k, 1]], sizes: [1, 1, 1], constantSize: true, stsc: [[1, k, 1]], chunkOffsets: [0] }), "stsz", 8, k);
  const m = at(1000).length;
  assert.equal(at(m).length, m);
  assert.equal((await read(at(m))).tracks[0].samples.count, m);
  await refuses(at(m + 1), "mp4-chunk-offset", new RegExp(`puts ${m + 1} samples of 1 bytes in one chunk, more than the whole ${m}-byte file holds`));
});
