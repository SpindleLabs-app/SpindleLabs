// F1b (FT1): the oracle's test media. Checks that the committed files are the
// ones FFmpeg read (their SHA-256), that the set covers every case the plan
// lists, that it stays under 2 MB, that FFmpeg's reading hangs together, and,
// where the pinned FFmpeg is installed, that a rebuild is byte-identical and a
// changed byte is caught.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const fixtures = fileURLToPath(new URL("./fixtures/", import.meta.url));
const tool = fileURLToPath(new URL("../tools/video_fixtures.py", import.meta.url));
const oracle = JSON.parse(readFileSync(join(fixtures, "oracle.json"), "utf8"));
const byName = new Map<string, any>(oracle.files.map((f: any) => [f.file, f]));
const video = (name: string) => byName.get(name).streams.find((s: any) => s.type === "video");
const audio = (name: string) => byName.get(name).streams.find((s: any) => s.type === "audio");

test("every committed media file is the one FFmpeg read, and nothing else is in the folder", () => {
  const expected = new Set<string>(["oracle.json"]);
  for (const file of oracle.files) {
    const bytes = readFileSync(join(fixtures, file.file));
    assert.equal(bytes.length, file.bytes, file.file);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), file.sha256, file.file);
    expected.add(file.file);
    for (const s of file.streams) if (s.lumaFile) expected.add(s.lumaFile);
  }
  assert.deepEqual(readdirSync(fixtures).sort(), [...expected].sort());
});

test("the whole set is under 2 MB", () => {
  const total = readdirSync(fixtures).reduce((sum, name) => sum + statSync(join(fixtures, name)).size, 0);
  assert.ok(total < 2_000_000, `${total} bytes`);
});

test("the set covers every case in the plan", () => {
  // H.264 with B-frames: some packet is stored before one it is shown after.
  const b = video("h264-bframes-aac.mp4");
  assert.equal(b.codec, "h264");
  assert.ok(b.packets.some((p: any, k: number) => k > 0 && p.pts < b.packets[k - 1].pts), "frames stored out of order");
  // An edit list that trims the start: 15 frames stored but hidden, the first shown is frame 15.
  const e = video("h264-edit-list.mp4");
  assert.equal(e.packets.filter((p: any) => p.discard).length, 15);
  assert.equal(e.frames[0].id, 15);
  assert.equal(e.frames.length, 45);
  // AAC with its 1024 priming samples: one hidden packet before time 0.
  for (const name of ["h264-bframes-aac.mp4", "aac-no-video.mp4"]) {
    const a = audio(name);
    assert.equal(a.codec, "aac");
    assert.deepEqual([a.packets[0].pts, a.packets[0].discard], [-1024, true], name);
  }
  // Variable frame rate: frame lengths of 1/30, 1/20 and 1/20 + 0.2 s, in 90 kHz ticks.
  const v = video("h264-vfr.mp4");
  assert.deepEqual(v.timeBase, [1, 90000]);
  const gaps = new Set(v.frames.slice(1).map((f: any, k: number) => f.pts - v.frames[k].pts));
  assert.deepEqual([...gaps].sort((x: any, y: any) => x - y), [3000, 4500, 22500]);
  // 29.97 fps.
  assert.deepEqual(video("h264-2997.mp4").rFrameRate, [30000, 1001]);
  // Odd sizes.
  assert.deepEqual([video("vp9-17x9.webm").width, video("vp9-17x9.webm").height], [17, 9]);
  assert.deepEqual([video("vp9-1x1.webm").width, video("vp9-1x1.webm").height], [1, 1]);
  // Rotation metadata, with the same stored pixels as the unturned file.
  assert.equal(video("h264-rotate-90.mp4").rotation, 90);
  assert.deepEqual(video("h264-rotate-90.mp4").frames, video("h264-2997.mp4").frames);
  // VP9, AV1 and Opus in WebM.
  assert.equal(video("vp9-opus.webm").codec, "vp9");
  assert.equal(video("av1.webm").codec, "av1");
  assert.equal(audio("vp9-opus.webm").codec, "opus");
  assert.equal(audio("vp9-opus.webm").initialPadding, 312);
  for (const name of ["vp9-opus.webm", "vp9-17x9.webm", "av1.webm"]) assert.match(byName.get(name).format, /webm/);
  // No audio, and no video.
  assert.equal(audio("h264-2997.mp4"), undefined);
  assert.equal(video("aac-no-video.mp4"), undefined);
  // F1c2. Fragmented: moof boxes, one from each keyframe; the first giving
  // base data offsets in tfhd, the second counting from each moof, with
  // negative composition offsets and no edit list.
  const top = (name: string) => {
    const bytes = readFileSync(join(fixtures, name));
    const types: string[] = [];
    for (let at = 0; at < bytes.length; at += bytes.readUInt32BE(at)) types.push(bytes.toString("latin1", at + 4, at + 8));
    return types;
  };
  for (const name of ["h264-frag-aac.mp4", "h264-frag-moof-base.mp4"]) {
    assert.ok(top(name).filter((t) => t === "moof").length >= 3, name);
    assert.equal(top(name).indexOf("moov"), 1, name);
  }
  assert.equal(video("h264-frag-aac.mp4").frames.length, 60);
  assert.equal(audio("h264-frag-aac.mp4").late, 1024);
  // Its runs are trun version 1 (signed composition offsets), one of them −512.
  const frag = readFileSync(join(fixtures, "h264-frag-moof-base.mp4"));
  const trun = frag.indexOf("trun", 0, "latin1");
  assert.equal(frag[trun + 4], 1);
  assert.ok(frag.includes(Buffer.from([0xff, 0xff, 0xfe, 0x00])), "a composition offset of −512");
  // HEVC and Opus in MP4; VP9 and AV1 in MP4.
  assert.deepEqual([video("hevc-opus.mp4").codec, video("hevc-opus.mp4").codecTag, audio("hevc-opus.mp4").codec], ["hevc", "hvc1", "opus"]);
  assert.deepEqual([video("vp9.mp4").codecTag, video("av1.mp4").codecTag], ["vp09", "av01"]);
  // Colour tagged: BT.709 full range.
  assert.deepEqual(video("h264-colr-full.mp4").colour, { range: "pc", space: "bt709", transfer: "bt709", primaries: "bt709" });
  // 96 kHz stereo AAC.
  assert.deepEqual([audio("aac-96k-stereo.mp4").sampleRate, audio("aac-96k-stereo.mp4").channels], [96000, 2]);
  // A long GOP: 10 s between keyframes (5 fps, so 50 frames).
  const g = video("h264-long-gop.mp4");
  const keys = g.frames.filter((f: any) => f.key).map((f: any) => f.id);
  assert.deepEqual(keys, [0, 50]);
  assert.deepEqual(g.rFrameRate, [5, 1]);
});

test("FFmpeg's reading hangs together: frames in time order, one per packet shown, every number once", () => {
  for (const file of oracle.files) {
    for (const s of file.streams.filter((x: any) => x.type === "video")) {
      const shown = s.packets.filter((p: any) => !p.discard);
      assert.equal(s.frames.length, shown.length, file.file);
      s.frames.forEach((f: any, k: number) => {
        if (k > 0) assert.ok(f.pts > s.frames[k - 1].pts, `${file.file} frame ${k}`);
        assert.match(f.md5, /^[0-9a-f]{32}$/);
      });
      // Decode times never go back; every number shows once and in order.
      s.packets.forEach((p: any, k: number) => k > 0 && assert.ok(p.dts > s.packets[k - 1].dts, `${file.file} packet ${k}`));
      const ids = s.frames.map((f: any) => f.id);
      if (s.width >= 16 && s.height >= 8) assert.deepEqual(ids, ids.map((_: unknown, k: number) => ids[0] + k));
      const luma = gunzipSync(readFileSync(join(fixtures, s.lumaFile)));
      assert.equal(luma.length, s.width * s.height * s.frames.length);
    }
    for (const a of file.streams.filter((x: any) => x.type === "audio")) {
      assert.equal(a.sampleRate, file.file === "aac-96k-stereo.mp4" ? 96000 : 48000);
      // FT2: each beep lands within 1 ms (48 samples) of where it was put, through a lossy codec
      // (after the priming samples a file without an edit list plays: a.late).
      for (const beep of a.beeps) assert.ok(Math.abs(beep.decodedStart - a.late - beep.start) <= 48, `${file.file} ${JSON.stringify(beep)}`);
    }
  }
});

// The rebuild needs the pinned FFmpeg (Ubuntu 24.04's packages). Where it is
// not installed (as on CI) these two say so and are skipped.
function pinnedFfmpeg(): string | false {
  const probe = spawnSync("ffmpeg", ["-hide_banner", "-version"], { encoding: "utf8" });
  if (probe.status !== 0) return "ffmpeg is not installed";
  const version = probe.stdout.split(/\s+/)[2];
  return version === oracle.ffmpeg ? false : `ffmpeg ${version} is not the pinned ${oracle.ffmpeg}`;
}
const skip = pinnedFfmpeg();

test("the script is deterministic: a rebuild with the pinned FFmpeg is byte-identical", { skip }, () => {
  const run = spawnSync("python3", ["-I", tool, "--check", fixtures], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.match(run.stdout, /byte-identical/);
});

test("break: one changed byte in a committed file makes the rebuild check fail", { skip }, () => {
  const copy = mkdtempSync(join(tmpdir(), "video-fixtures-"));
  try {
    cpSync(fixtures, copy, { recursive: true });
    const target = join(copy, "av1.webm");
    const bytes = readFileSync(target);
    bytes[bytes.length - 1] ^= 1;
    writeFileSync(target, bytes);
    const run = spawnSync("python3", ["-I", tool, "--check", copy], { encoding: "utf8" });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /not byte-identical on a rebuild: \['av1.webm'\]/);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
