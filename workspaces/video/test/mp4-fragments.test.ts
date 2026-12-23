// F1c2: fragmented MP4 (moov with mvex, then moof + mdat pieces). A file built
// by hand with its times and byte offsets worked out, each way a fragment can
// place its data, defaults from tfhd and trex, a seeded comparison with a
// simple model, and a break for each refusal. (Agreement with FFmpeg on the two
// fragmented fixtures is in mp4.test.ts.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { blobSource, bytesSource, MAX_MOOV_BYTES, MAX_SAMPLES, mp4Sample, readMp4, type ByteSource, type Mp4Track } from "../src/mp4/index.ts";
import { VideoError, type VideoErrorCode } from "../src/errors.ts";
import { box, buildFragmented, buildMp4, cc, concat, find, full, mulberry32, u32, u64, zeros, type FragmentedSpec, type RunSample, type TrackSpec, type TrafSpec } from "./mp4-build.ts";

const read = (bytes: Uint8Array) => readMp4(bytesSource(bytes));
const samples = (t: Mp4Track) => Array.from({ length: t.samples.count }, (_, k) => mp4Sample(t, k));
const empty = (over: Partial<TrackSpec> = {}): TrackSpec => ({ stts: [], sizes: [], stsc: [], ...over });

async function refuses(bytes: Uint8Array | Promise<unknown>, code: VideoErrorCode, message?: string | RegExp): Promise<void> {
  await assert.rejects(bytes instanceof Uint8Array ? read(bytes) : bytes, (e: unknown) => {
    assert.ok(e instanceof VideoError, String(e));
    assert.equal(e.code, code, e.message);
    if (typeof message === "string") assert.equal(e.message, message);
    else if (message) assert.match(e.message, message);
    return true;
  });
}

// Sample flags: 0x10000 = not a sync sample; 0x1000000 = depends on others
// (sample_depends_on 1); 0x2000000 = depends on no other (sample_depends_on 2).
const NOT_SYNC = 0x10000;

// ------------------------------------------------------------ hand-worked

// Track 1 (timescale 1000), its movie box tables empty; trex: description 1,
// duration 100, size 0, flags NOT_SYNC (most video samples aren't keyframes).
//
// Fragment 1, base = its moof (default-base-is-moof), no tfdt so decode time
// starts at 0. One run, data offset to its data, first-sample flags 0 (a
// keyframe), sizes 5, 6, 7, composition offsets 100, 200, 0 (I, P, B):
//   sample 1: dts 0,   cts 100, key, bytes mdat1+0..5
//   sample 2: dts 100, cts 300,      bytes mdat1+5..11
//   sample 3: dts 200, cts 200,      bytes mdat1+11..18
// Decode time runs on to 300.
//
// Fragment 2, base implicit (the moof, as the first traf), tfdt 400: a gap of
// 100 after 300. tfhd default duration 25. Run 1 (data offset) of two samples
// with their own durations, sizes and flags: 0x2000000 (depends on no other:
// a keyframe), then 0x1010000 (not sync, depends on others). Run 2, no data
// offset (follows run 1's data), one sample of size 2 with the defaults:
// duration 25 (tfhd), flags NOT_SYNC (trex).
//   sample 4: dts 400, cts 400, dur 50, key, bytes mdat2+0..4
//   sample 5: dts 450, cts 450, dur 50,      bytes mdat2+4..7
//   sample 6: dts 500, cts 500, dur 25,      bytes mdat2+7..9
// No edit list: every sample shown, pts = cts.
const handSpec: FragmentedSpec = {
  tracks: [empty()],
  trex: { 1: [1, 100, 0, NOT_SYNC] },
  fragments: [
    [{ trackId: 1, base: "moof", runs: [{ firstFlags: 0, samples: [{ size: 5, cts: 100 }, { size: 6, cts: 200 }, { size: 7, cts: 0 }] }] }],
    [{ trackId: 1, base: "implicit", tfdt: 400, duration: 25, runs: [
      { samples: [{ duration: 50, size: 4, flags: 0x2000000 }, { duration: 50, size: 3, flags: 0x1010000 }] },
      { dataOffset: false, samples: [{ size: 2 }] },
    ] }],
  ],
};
const hand = buildFragmented(handSpec);

test("hand-worked: two fragments, base from the moof and implicit, defaults from tfhd and trex, a tfdt gap", async () => {
  const m = await read(hand);
  assert.equal(m.fragmented, true);
  assert.deepEqual(m.compatibleBrands, ["iso5", "iso6", "mp41"]);
  const t = m.tracks[0];
  const mdat1 = find(hand, "mdat") + 8;
  const mdat2 = find(hand, "mdat", mdat1) + 8;
  assert.deepEqual(samples(t), [
    { dts: 0, cts: 100, pts: 100, duration: 100, offset: mdat1, size: 5, key: true, shown: true },
    { dts: 100, cts: 300, pts: 300, duration: 100, offset: mdat1 + 5, size: 6, key: false, shown: true },
    { dts: 200, cts: 200, pts: 200, duration: 100, offset: mdat1 + 11, size: 7, key: false, shown: true },
    { dts: 400, cts: 400, pts: 400, duration: 50, offset: mdat2, size: 4, key: true, shown: true },
    { dts: 450, cts: 450, pts: 450, duration: 50, offset: mdat2 + 4, size: 3, key: false, shown: true },
    { dts: 500, cts: 500, pts: 500, duration: 25, offset: mdat2 + 7, size: 2, key: false, shown: true },
  ]);
  // Each byte range holds that sample's own bytes (numbered within its mdat).
  for (const [k, fill] of [[0, 0], [1, 1], [2, 2], [3, 0], [4, 1], [5, 2]]) {
    const s = mp4Sample(t, k);
    assert.ok(hand.subarray(s.offset, s.offset + s.size).every((x) => x === fill), `sample ${k + 1}`);
  }
  // Typed arrays come cut to the sample count.
  assert.equal(t.samples.dts.length, 6);
  // A plain file is not fragmented.
  assert.equal((await read(buildMp4({ tracks: [{ stts: [[1, 1]], sizes: [1], stsc: [[1, 1, 1]] }] }))).fragmented, false);
});

test("reads: box headers, the movie box, and each moof with the 16 bytes after it (its mdat's header), never the media", async () => {
  const asked: [number, number][] = [];
  const source: ByteSource = { size: hand.length, read: async (o, n) => (asked.push([o, n]), hand.subarray(o, o + n)) };
  await readMp4(source);
  const moov = find(hand, "moov");
  const moof1 = find(hand, "moof");
  const mdat1 = find(hand, "mdat");
  const moof2 = find(hand, "moof", mdat1);
  const mdat2 = find(hand, "mdat", moof2);
  const len = (at: number) => new DataView(hand.buffer).getUint32(at);
  assert.deepEqual(asked, [
    [0, 16], [moov, 16], [moof1, 16],
    [0, moov], [moov, len(moov)], // ftyp and moov, read when the first fragment needs them
    [moof1, len(moof1) + 16],
    [moof2, 16], [moof2, len(moof2) + 16],
  ]);
  assert.equal(mdat2 + len(mdat2), hand.length);
  // The same through a Blob.
  assert.deepEqual(samples((await readMp4(blobSource(new Blob([hand])))).tracks[0]), samples((await read(hand)).tracks[0]));
});

// ------------------------------------------------------------ variants

const oneTrack = (traf: Partial<TrafSpec>, trex: [number, number, number, number] = [1, 10, 3, 0], tracks = [empty()]) =>
  buildFragmented({ tracks, trex: { 1: trex }, fragments: [[{ trackId: 1, runs: [{ samples: [{}, {}] }], ...traf }]] });

test("data base: tfhd's own offset, the moof, or implicit all place the same bytes", async () => {
  const want = async (f: Uint8Array) => samples((await read(f)).tracks[0]).map((s) => [s.offset - find(f, "mdat") - 8, s.size]);
  for (const base of ["explicit", "moof", "implicit"] as const) assert.deepEqual(await want(oneTrack({ base })), [[0, 3], [3, 3]], base);
  // Two track fragments in one moof, implicit bases: the second's base is where the first's data ended.
  const two = buildFragmented({
    tracks: [empty(), empty({ handler: "soun" })],
    trex: { 1: [1, 10, 3, 0], 2: [1, 1024, 4, 0] },
    fragments: [[
      { trackId: 1, base: "implicit", runs: [{ samples: [{}, {}] }] },
      { trackId: 2, base: "implicit", runs: [{ dataOffset: false, samples: [{}, {}, {}] }] },
    ]],
  });
  const m = await read(two);
  const body = find(two, "mdat") + 8;
  assert.deepEqual(samples(m.tracks[1]).map((s) => s.offset - body), [6, 10, 14]);
  assert.deepEqual(samples(m.tracks[1]).map((s) => s.dts), [0, 1024, 2048]);
  // A run's data offset counts from the base, and may be set to anything inside the file.
  const moved = oneTrack({ base: "moof", runs: [{ dataOffset: 0, samples: [{}, {}] }] });
  assert.deepEqual(samples((await read(moved)).tracks[0]).map((s) => s.offset), [find(moved, "moof"), find(moved, "moof") + 3]);
});

test("defaults: a field in the run wins, then tfhd's, then trex's; first-sample flags only for the first", async () => {
  const t = async (f: Uint8Array) => samples((await read(f)).tracks[0]);
  assert.deepEqual((await t(oneTrack({}))).map((s) => [s.duration, s.size, s.key]), [[10, 3, true], [10, 3, true]]);
  assert.deepEqual((await t(oneTrack({ duration: 20, size: 2, flags: NOT_SYNC }))).map((s) => [s.duration, s.size, s.key]), [[20, 2, false], [20, 2, false]]);
  const run = { firstFlags: 0, samples: [{ duration: 7, size: 1 }, { duration: 8, size: 2 }] };
  assert.deepEqual((await t(oneTrack({ flags: NOT_SYNC, duration: 20, runs: [run] }))).map((s) => [s.duration, s.size, s.key]), [[7, 1, true], [8, 2, false]]);
  // A sample is a keyframe unless not-sync or depends-on-others (the low bit of sample_depends_on, as FFmpeg reads it):
  // depends-on-none (2) and unknown (0) are keyframes; the reserved 3 is not (the safe side: decoding starts earlier).
  const flags = [0, NOT_SYNC, 0x1000000, 0x2000000, 0x3000000, 0x2010000];
  const keys = await t(oneTrack({ runs: [{ samples: flags.map((f) => ({ flags: f })) }] }));
  assert.deepEqual(keys.map((s) => s.key), [true, false, false, true, false, false]);
});

test("composition offsets: trun version 0 and 1 both read as signed; with an edit list of segment 0, as FFmpeg writes", async () => {
  for (const version of [0, 1]) {
    const f = oneTrack({ runs: [{ version, samples: [{ cts: 20 }, { cts: -10 }] }] });
    assert.deepEqual(samples((await read(f)).tracks[0]).map((s) => s.cts), [20, 0], `version ${version}`);
  }
  // An edit list in the movie box from media time 10, segment 0 (to the end, the fragments' length unknown when it was written).
  const f = oneTrack({ runs: [{ samples: [{ cts: 10 }, { cts: 10 }, { cts: 10 }] }] }, [1, 10, 3, 0], [empty({ edits: [[0, 10, 0x10000]] })]);
  const t = (await read(f)).tracks[0];
  assert.deepEqual([t.shift, t.shownFrom, t.shownTo], [-10, 10, Infinity]);
  assert.deepEqual(samples(t).map((s) => s.pts), [0, 10, 20]);
});

test("decode times: tfdt sets a fragment's start (versions 0 and 1); without one it follows on; samples in moov come first", async () => {
  const frags = (a: number | undefined, b: number | undefined, version = 0) => buildFragmented({
    tracks: [empty()], trex: { 1: [1, 10, 1, 0] },
    fragments: [[{ trackId: 1, tfdt: a, tfdtVersion: version, runs: [{ samples: [{}, {}] }] }], [{ trackId: 1, tfdt: b, tfdtVersion: version, runs: [{ samples: [{}] }] }]],
  });
  const dts = async (f: Uint8Array) => samples((await read(f)).tracks[0]).map((s) => s.dts);
  assert.deepEqual(await dts(frags(undefined, undefined)), [0, 10, 20]);
  assert.deepEqual(await dts(frags(5, undefined)), [5, 15, 25]);
  assert.deepEqual(await dts(frags(0, 20)), [0, 10, 20]); // exactly where the first ended
  assert.deepEqual(await dts(frags(0, 1000, 1)), [0, 10, 1000]);
  assert.deepEqual(await dts(frags(2 ** 40, 2 ** 40 + 20, 1)), [2 ** 40, 2 ** 40 + 10, 2 ** 40 + 20]);
  // Two samples in the movie box's own tables, then a fragment carrying on from 200.
  const mixed = buildFragmented({ tracks: [{ stts: [[2, 100]], sizes: [1, 1], stsc: [[1, 2, 1]], chunkOffsets: [0] }], trex: { 1: [1, 10, 1, 0] }, fragments: [[{ trackId: 1, runs: [{ samples: [{}] }] }]] });
  assert.deepEqual(await dts(mixed), [0, 100, 200]);
});

test("other boxes: styp, sidx, emsg and an mfra at the end are passed over; an empty fragment adds nothing", async () => {
  const f = buildFragmented({ ...handSpec, after: [box("mfra", full("mfro", 0, 0, u32(16)))] });
  assert.deepEqual(samples((await read(f)).tracks[0]), samples((await read(hand)).tracks[0]));
  const extra = concat(hand.subarray(0, find(hand, "moof")), box("styp", cc("msdh")), box("sidx", zeros(24)), hand.subarray(find(hand, "moof")), box("emsg", zeros(8)));
  assert.deepEqual(samples((await read(extra)).tracks[0]).map((s) => s.dts), [0, 100, 200, 400, 450, 500]);
  const none = buildFragmented({ tracks: [empty()], trex: { 1: [1, 10, 1, 0] }, fragments: [[{ trackId: 1, runs: [] }], [{ trackId: 1, runs: [{ samples: [] }] }]] });
  assert.equal((await read(none)).tracks[0].samples.count, 0);
  // A track the fragments never mention keeps its movie box samples (none here).
  const other = buildFragmented({ tracks: [empty(), empty({ handler: "soun" })], trex: { 1: [1, 10, 1, 0], 2: [1, 10, 1, 0] }, fragments: [[{ trackId: 1, runs: [{ samples: [{}] }] }]] });
  assert.deepEqual((await read(other)).tracks.map((t) => t.samples.count), [1, 0]);
});

test("many fragments: one a second for an hour (3,600) through a Blob, in a few seconds", async () => {
  const fragments = Array.from({ length: 3600 }, (_, i) => [{ trackId: 1, tfdt: i * 30, runs: [{ samples: Array.from({ length: 30 }, (): RunSample => ({ size: 1 })) }] }] as TrafSpec[]);
  const f = buildFragmented({ tracks: [empty()], trex: { 1: [1, 1, 1, 0] }, fragments });
  const start = performance.now();
  const t = (await readMp4(blobSource(new Blob([f])))).tracks[0];
  const ms = performance.now() - start;
  assert.equal(t.samples.count, 108_000);
  assert.equal(t.samples.dts[107_999], 107_999);
  assert.ok(ms < 5000, `${ms.toFixed(0)} ms`);
});

// ------------------------------------------------------------ seeded model

/** The simple model: every sample listed out in order, base offsets and defaults resolved by plain rules. */
function model(spec: FragmentedSpec, file: Uint8Array) {
  const out: { dts: number; cts: number; duration: number; offset: number; size: number; key: boolean }[] = [];
  let next = 0;
  let mdatFrom = 0;
  for (const trafs of spec.fragments) {
    const moof = find(file, "moof", mdatFrom);
    const mdat = find(file, "mdat", moof);
    mdatFrom = mdat;
    let at = mdat + 8;
    for (const t of trafs) {
      const trex = spec.trex![t.trackId];
      if (t.tfdt !== undefined) next = t.tfdt;
      for (const r of t.runs) {
        r.samples.forEach((s, j) => {
          const flags = s.flags ?? (j === 0 && r.firstFlags !== undefined ? r.firstFlags : t.flags ?? trex[3]);
          const duration = s.duration ?? t.duration ?? trex[1];
          const size = s.size ?? t.size ?? trex[2];
          out.push({ dts: next, cts: next + (s.cts ?? 0), duration, offset: at, size, key: (flags & 0x1010000) === 0 });
          next += duration;
          at += size;
        });
      }
    }
  }
  return out;
}

test("seeded (2028): 200 random fragmented files agree with a simple model sample by sample", async () => {
  const rand = mulberry32(2028);
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const maybe = <T,>(v: () => T) => (rand() < 0.5 ? v() : undefined);
  let refusedEmpty = 0;
  for (let n = 0; n < 200; n++) {
    let time = 0;
    const fragments: TrafSpec[][] = [];
    for (let i = int(1, 5); i > 0; i--) {
      const tfdt = maybe(() => time + int(0, 3) * 7);
      const runs = Array.from({ length: int(0, 3) }, (_, r) => ({
        version: int(0, 1),
        dataOffset: r === 0 || rand() < 0.5,
        firstFlags: maybe(() => [0, 0x10000, 0x2000000][int(0, 2)]),
        samples: Array.from({ length: int(0, 6) }, () => ({ duration: maybe(() => int(0, 50)), size: maybe(() => int(0, 9)), flags: maybe(() => [0, 0x10000, 0x1000000, 0x2000000][int(0, 3)]), cts: maybe(() => int(-5, 60)) })),
      }));
      // A run's fields are written for every sample or none: fill the gaps the way the builder writes them (0).
      for (const r of runs) for (const k of ["duration", "size", "flags", "cts"] as const) if (r.samples.some((s) => s[k] !== undefined)) for (const s of r.samples) s[k] ??= 0;
      const traf: TrafSpec = { trackId: 1, base: (["explicit", "moof", "implicit"] as const)[int(0, 2)], tfdt, tfdtVersion: int(0, 1), duration: maybe(() => int(0, 40)), size: maybe(() => int(0, 9)), flags: maybe(() => [0, 0x10000][int(0, 1)]), runs };
      fragments.push([traf]);
      time = Math.max(time, tfdt ?? time);
      for (const r of runs) for (const s of r.samples) time += s.duration ?? traf.duration ?? 13;
    }
    const spec: FragmentedSpec = { tracks: [empty()], trex: { 1: [1, 13, int(1, 5), [0, 0x10000][int(0, 1)]] }, fragments };
    const f = buildFragmented(spec);
    // The model's one refusal (app hunt A6-8): a run of more than one sample with no sizes of its own whose default size
    // (the traf's, else the trex's) is 0, the first such run in file order.
    const emptyRun = fragments.some(([t]) => t.runs.some((r) => r.samples.length > 1 && r.samples.every((x) => x.size === undefined) && (t.size ?? spec.trex![1][2]) === 0));
    if (emptyRun) {
      await refuses(f, "mp4-fragment", /samples of 0 bytes each\. A sample holds at least one byte\.$/);
      refusedEmpty++;
      continue;
    }
    const got = samples((await read(f)).tracks[0]).map(({ dts, cts, duration, offset, size, key }) => ({ dts, cts, duration, offset, size, key }));
    assert.deepEqual(got, model(spec, f), `case ${n}`);
  }
  assert.ok(refusedEmpty > 0 && refusedEmpty < 100, `both kinds met: ${refusedEmpty} of 200 refused`);
});

// ------------------------------------------------------------ breaks

test("break: a fragment before the movie box, or in a file whose movie box has no mvex, is refused as mp4-fragment", async () => {
  const moov = find(hand, "moov");
  const moof = find(hand, "moof");
  const len = new DataView(hand.buffer).getUint32(moov);
  const swapped = concat(hand.subarray(0, moov), hand.subarray(moof), hand.subarray(moov, moov + len));
  await refuses(swapped, "mp4-fragment", `This file has a fragment (moof) at byte ${moov} before its movie box, so the fragment's tracks aren't known.`);
  const plain = buildFragmented({ ...handSpec, trex: undefined });
  await refuses(plain, "mp4-fragment", `This file has a fragment (moof) at byte ${find(plain, "moof")}, but its movie box doesn't say it has fragments (no mvex box).`);
  // No moov at all: still the missing movie box.
  await refuses(concat(hand.subarray(0, moov), hand.subarray(moof)), "mp4-fragment", /before its movie box/);
});

test("break: a fragment for a track the movie box doesn't have, or one without trex, is refused as mp4-fragment", async () => {
  const stranger = buildFragmented({ tracks: [empty()], trex: { 1: [1, 1, 1, 0] }, fragments: [[{ trackId: 7, runs: [] }]] });
  await refuses(stranger, "mp4-fragment", `The fragment at byte ${find(stranger, "moof")} holds samples for track id 7, which the movie box doesn't have.`);
  const noTrex = buildFragmented({ tracks: [empty(), empty()], trex: { 1: [1, 1, 1, 0] }, fragments: [[{ trackId: 2, runs: [] }]] });
  await refuses(noTrex, "mp4-fragment", `The fragment at byte ${find(noTrex, "moof")} holds samples for track 2, which has no fragment defaults (trex) in the movie box.`);
});

test("break: a fragment starting before the samples already read end is refused (overlap); one starting exactly there reads", async () => {
  const f = (b: number) => buildFragmented({ tracks: [empty()], trex: { 1: [1, 10, 1, 0] }, fragments: [[{ trackId: 1, tfdt: 0, runs: [{ samples: [{}, {}] }] }], [{ trackId: 1, tfdt: b, runs: [{ samples: [{}] }] }]] });
  await read(f(20));
  const bad = f(19);
  await refuses(bad, "mp4-fragment", `Track 1's fragment at byte ${find(bad, "moof", find(bad, "mdat"))} starts at decode time 19, before the samples already read end (20).`);
});

test("break: a fragment using another sample description is refused, from tfhd or trex", async () => {
  const f = oneTrack({ description: 2 });
  await refuses(f, "mp4-sample-descriptions", `Track 1's fragment at byte ${find(f, "moof")} uses sample description 2, and only the first is read.`);
  await refuses(oneTrack({}, [0, 10, 3, 0]), "mp4-sample-descriptions", /uses sample description 0/);
  await read(oneTrack({ description: 1 }, [0, 10, 3, 0]));
});

test("break: fragment samples past the end of the file or before its start are refused as chunk-offset", async () => {
  const past = oneTrack({ base: "moof", runs: [{ dataOffset: 1_000_000, samples: [{}] }] });
  const from = find(past, "moof") + 1_000_000;
  await refuses(past, "mp4-chunk-offset", `Track 1's sample 1 lies at bytes ${from} to ${from + 3}, past the end of the ${past.length}-byte file. The file may be cut short.`);
  const before = oneTrack({ base: "moof", runs: [{ dataOffset: -1_000_000, samples: [{}] }] });
  await refuses(before, "mp4-chunk-offset", new RegExp(`Track 1's sample 1 lies at bytes ${find(before, "moof") - 1_000_000} to ${find(before, "moof") - 1_000_000 + 3}, before the start\\. The file may be cut short\\.$`));
  // Exactly to the end reads: the last sample ends at the file's last byte.
  const exact = oneTrack({});
  const t = (await read(exact)).tracks[0];
  assert.equal(mp4Sample(t, 1).offset + mp4Sample(t, 1).size, exact.length);
  // One byte less: the fragment is read before its mdat's header, so the sample past the end is what is refused.
  await refuses(exact.subarray(0, exact.length - 1), "mp4-chunk-offset", new RegExp(`past the end of the ${exact.length - 1}-byte file`));
});

test("break: fragment boxes cut short, missing or doubled", async () => {
  // A run listing more samples than its box holds.
  const f = oneTrack({ runs: [{ count: 3, samples: [{ size: 1 }, { size: 1 }] }] });
  await refuses(f, "mp4-box-short", /lists 3 entries of 4 bytes and holds 8 bytes/);
  // No tfhd in a traf; two tfdt.
  const noTfhd = concat(hand.subarray(0, find(hand, "moof")), box("moof", full("mfhd", 0, 0, u32(1)), box("traf", full("tfdt", 0, 0, u32(0)))));
  await refuses(noTfhd, "mp4-box-missing", `The track fragment has no "tfhd" box, which it needs.`);
  const twoTfdt = concat(hand.subarray(0, find(hand, "moof")), box("moof", box("traf", full("tfhd", 0, 0, u32(1)), full("tfdt", 0, 0, u32(0)), full("tfdt", 0, 0, u32(0)))));
  await refuses(twoTfdt, "mp4-box-duplicate", `The track fragment has 2 "tfdt" boxes where there should be one.`);
  // tfhd's flags promising fields it doesn't hold.
  const shortTfhd = concat(hand.subarray(0, find(hand, "moof")), box("moof", box("traf", full("tfhd", 0, 0x3b, u32(1), u64(0)))));
  await refuses(shortTfhd, "mp4-box-short", /"tfhd" box/);
  // Two trex for one track.
  const twice = buildFragmented({ tracks: [empty()], trex: { 1: [1, 1, 1, 0] }, fragments: [] });
  const trex = find(twice, "trex");
  const doubled = concat(twice.subarray(0, trex), twice.subarray(trex, trex + 32), twice.subarray(trex));
  const view = new DataView(doubled.buffer);
  for (const type of ["moov", "mvex"]) view.setUint32(find(doubled, type), view.getUint32(find(doubled, type)) + 32);
  await refuses(doubled, "mp4-box-duplicate", "The movie box has two fragment defaults (trex) for track id 1 where there should be one.");
});

test("break: more samples than the limit across fragments is refused before room is made", async () => {
  // A run claiming MAX_SAMPLES samples of all-default fields (no bytes each), after one sample already read.
  const f = buildFragmented({ tracks: [empty()], trex: { 1: [1, 1, 0, 0] }, fragments: [[{ trackId: 1, runs: [{ samples: [{}] }, { dataOffset: false, count: MAX_SAMPLES, samples: [] }] }]] });
  await refuses(f, "mp4-too-many-samples", `Track 1 has more than the ${MAX_SAMPLES} samples (24 hours at 240 frames a second) read, counting its fragments.`);
});

test("break: decode times past exact whole numbers are refused as time-range", async () => {
  const huge = oneTrack({ tfdt: 2 ** 53, tfdtVersion: 1 });
  await refuses(huge, "time-range", `Track 1's fragment at byte ${find(huge, "moof")} starts past the largest exact whole number.`);
  // Just under: the durations then carry the end past 2^53.
  await refuses(oneTrack({ tfdt: 2 ** 53 - 15, tfdtVersion: 1 }), "time-range", "Track 1's times run past the largest exact whole number.");
  await read(oneTrack({ tfdt: 2 ** 53 - 21, tfdtVersion: 1 }));
});

test("break: a fragment header over the limit is refused before it is read", async () => {
  const moof = find(hand, "moof");
  const size = moof + 8 + MAX_MOOV_BYTES + 1;
  const asked: number[] = [];
  const source: ByteSource = {
    size,
    read: async (o, n) => {
      asked.push(o);
      if (o === moof) return concat(u32(MAX_MOOV_BYTES + 1), cc("moof"), zeros(n - 8));
      return hand.subarray(o, o + n);
    },
  };
  await refuses(readMp4(source), "mp4-moov-limit", `This file's fragment header at byte ${moof} is ${MAX_MOOV_BYTES + 1} bytes, more than the ${MAX_MOOV_BYTES} read.`);
  assert.ok(!asked.some((o, i) => o === moof && i > asked.indexOf(moof)), "the moof itself is never read");
});

// ------------------------------------------------------------ edges (found by the mutation check)

test("an mehd before the trex boxes is passed over; two mvex are refused", async () => {
  // (The 16-byte mehd moves every sample's offset by 16.)
  const plain = samples((await read(hand)).tracks[0]);
  assert.deepEqual(samples((await read(buildFragmented({ ...handSpec, mehd: true }))).tracks[0]), plain.map((x) => ({ ...x, offset: x.offset + 16 })));
  await refuses(buildFragmented({ ...handSpec, mvexCount: 2 }), "mp4-box-duplicate", `The movie box has 2 "mvex" boxes where there should be one.`);
});

test("a second movie box or ftyp after the fragments is still refused", async () => {
  const moov = find(hand, "moov");
  const len = new DataView(hand.buffer).getUint32(moov);
  await refuses(concat(hand, hand.subarray(moov, moov + len)), "mp4-box-duplicate", `The file has 2 "moov" boxes where there should be one.`);
  await refuses(concat(hand, hand.subarray(0, moov)), "mp4-box-duplicate", `The file has 2 "ftyp" boxes where there should be one.`);
});

test("the fragment header limit: exactly MAX_MOOV_BYTES is read, at any offset", async () => {
  const moof = find(hand, "moof");
  const size = moof + MAX_MOOV_BYTES;
  const source: ByteSource = {
    size,
    read: async (o, n) => (o === moof ? concat(u32(MAX_MOOV_BYTES), cc("moof"), zeros(n - 8)) : hand.subarray(o, o + n)),
  };
  const m = await readMp4(source);
  assert.equal(m.fragmented, true);
  assert.equal(m.tracks[0].samples.count, 0);
});

test("a sample at byte 0 of the file is inside it", async () => {
  const f = oneTrack({ base: "moof", runs: [{ samples: [{}] }] });
  const at0 = oneTrack({ base: "moof", runs: [{ dataOffset: -find(f, "moof"), samples: [{}] }] });
  assert.deepEqual(samples((await read(at0)).tracks[0]).map((s) => s.offset), [0]);
  await refuses(oneTrack({ base: "moof", runs: [{ dataOffset: -find(f, "moof") - 1, samples: [{}] }] }), "mp4-chunk-offset", /lies at bytes -1 to 2, before the start/);
  // From byte 0 but longer than the file: past the end, not before the start.
  const long = oneTrack({ base: "moof", runs: [{ dataOffset: -find(f, "moof"), samples: [{ size: 3 }] }] });
  new DataView(long.buffer).setUint32(find(long, "trun") + 20, 100_000); // the run's one size field
  await refuses(long, "mp4-chunk-offset", `Track 1's sample 1 lies at bytes 0 to 100000, past the end of the ${long.length}-byte file. The file may be cut short.`);
});

test("edit lists over fragments: the media's end counts composition offsets; a zero-length sample at the edit's start is shown", async () => {
  // One sample, dts 0, duration 10, composition offset +20: on from 20 to 30, so the media ends at 30.
  // An edit from media time 25 starts inside it and reads; from 30 it starts at the end and is refused.
  const at = (m: number) => oneTrack({ runs: [{ samples: [{ duration: 10, cts: 20 }] }] }, [1, 10, 3, 0], [empty({ edits: [[0, m, 0x10000]] })]);
  assert.deepEqual(samples((await read(at(25))).tracks[0]).map((s) => [s.cts, s.shown]), [[20, true]]);
  await refuses(at(30), "mp4-edit-list-length", /the media ends at 30/);
  // Durations 0 and 10 at cts 10 and 10; an edit from 10: both on at 10.
  const zero = oneTrack({ runs: [{ samples: [{ duration: 0, cts: 10 }, { duration: 10, cts: 10 }] }] }, [1, 10, 3, 0], [empty({ edits: [[0, 10, 0x10000]] })]);
  assert.deepEqual(samples((await read(zero)).tracks[0]).map((s) => [s.cts, s.shown]), [[10, true], [10, true]]);
});

test("break: fragment times past exact whole numbers, through the earliest time or the next decode time", async () => {
  // A sample at cts −5 (dts 0), then one at 2^53 − 3 lasting 2: the media ends at 2^53 − 1. An edit from 2^53 − 3
  // moves the −5 sample to −5 − (2^53 − 3) = −2^53 − 2, past the largest exact whole number below zero.
  const far = buildFragmented({
    tracks: [empty({ edits: [[0, 2 ** 53 - 3, 0x10000]], elstVersion: 1 })], trex: { 1: [1, 1, 1, 0] },
    fragments: [[{ trackId: 1, tfdt: 0, runs: [{ version: 1, samples: [{ duration: 1, cts: -5 }] }] }], [{ trackId: 1, tfdt: 2 ** 53 - 3, tfdtVersion: 1, runs: [{ samples: [{ duration: 2 }] }] }]],
  });
  await refuses(far, "time-range", "Track 1's edit list moves its times past the largest exact whole number.");
  // The next decode time past 2^53 while every composition time stays below it (a large negative offset).
  const next = oneTrack({ tfdt: 2 ** 53 - 10, tfdtVersion: 1, runs: [{ version: 1, samples: [{ duration: 20, cts: -(2 ** 31) }] }] });
  await refuses(next, "time-range", "Track 1's times run past the largest exact whole number.");
});

test("exactly MAX_SAMPLES across fragments reads", async () => {
  // Samples of 1 byte (a run of empty ones is refused since app hunt A6-8), with a free box after the fragment so the
  // run's MAX_SAMPLES − 1 bytes lie inside the file.
  const f = buildFragmented({ tracks: [empty()], trex: { 1: [1, 1, 1, 0] }, fragments: [[{ trackId: 1, runs: [{ samples: [{}] }, { dataOffset: false, count: MAX_SAMPLES - 1, samples: [] }] }]] });
  assert.equal((await read(concat(f, box("free", new Uint8Array(MAX_SAMPLES))))).tracks[0].samples.count, MAX_SAMPLES);
});

test("break: a run of default-size samples past the end of the file is refused before room is made (merge review D4)", async () => {
  // A few hundred bytes whose run claims MAX_SAMPLES − 1 samples of the
  // trex's 1 byte each, no field per sample: before this check the reader
  // made room for all of them (about 29 bytes each) and only then found
  // the second past the end. Run samples lie one after another from the
  // run's start, so count × size must fit between it and the file's end.
  const f = buildFragmented({ tracks: [empty()], trex: { 1: [1, 1, 1, 0] }, fragments: [[{ trackId: 1, runs: [{ samples: [{}] }, { dataOffset: false, count: MAX_SAMPLES - 1, samples: [] }] }]] });
  assert.ok(f.length < 2048, String(f.length));
  await refuses(f, "mp4-chunk-offset", new RegExp(`lists ${MAX_SAMPLES - 1} samples of 1 bytes from byte \\d+, past the end of the ${f.length}-byte file`));
});

test("break (app hunt A6-8): a run of empty samples by default is refused before room is made for them", async () => {
  // trex's default size 0 and a run with no sizes of its own: two samples of 0 bytes each.
  const two = oneTrack({}, [1, 10, 0, 0]);
  await refuses(two, "mp4-fragment", "Track 1's fragment at byte " + find(two, "moof") + " lists 2 samples of 0 bytes each. A sample holds at least one byte.");
  // The hunt's file: the same run made to claim 20,000,000 samples. Refused at once, with no room reserved (it took ~600 MB).
  const many = oneTrack({}, [1, 10, 0, 0]);
  const trun = find(many, "trun");
  new DataView(many.buffer, many.byteOffset, many.byteLength).setUint32(trun + 12, 20_000_000);
  const before = process.memoryUsage().arrayBuffers;
  await refuses(many, "mp4-fragment", /lists 20000000 samples of 0 bytes each/);
  assert.ok(process.memoryUsage().arrayBuffers - before < 50e6, "no room made for 20 million samples");
  // The same run with sizes of its own (1 byte each) still reads: the rule is only about the default.
  const sized = oneTrack({ runs: [{ samples: [{ size: 1 }, { size: 1 }] }] }, [1, 10, 0, 0]);
  assert.deepEqual(samples((await read(sized)).tracks[0]).map((s) => s.size), [1, 1]);
});
