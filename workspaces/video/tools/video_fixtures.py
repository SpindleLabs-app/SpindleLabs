"""VideoLab's oracle (F1b, docs/progress/video.md; FT1 and FT2 in the roadmap).

FFmpeg, the most widely used video tool, writes small test files and then
writes down its own reading of each one: every packet in decode order (its
presentation and decode times, duration, keyframe flag, byte size and byte
offset in the file), every decoded frame
in presentation order (its time, keyframe flag and the MD5 of its decoded
pixels), each stream's settings and, for audio, where the beeps land after
decoding. Our TypeScript readers must agree with this reading exactly, the way
the kernel is checked against OpenCascade and the Image readers against Pillow.

Every frame shows its own number as a 4 x 4 block pattern (FT2): cell (r, c)
is bit 4r + c of a 16-bit word, white for 1 and black for 0. Bits 0-11 hold
the frame number, lowest bit first; bits 12-15 hold a CRC-4 of those 12 bits
(polynomial x^4 + x + 1, start 0) XOR 0b1010, so an all-black or all-white
frame never reads as a number and any one flipped block is caught. The cells
fill the frame: each is floor(W / 4) x floor(H / 4) pixels from the top left,
and a reader looks only at each cell's middle half. test/frame-id.ts is the
TypeScript reader; read_number() below is an independent second one, used
here to prove every decoded frame of every file still carries its number.

Audio is 48 kHz mono with 1 kHz beeps (half full scale, 50 ms) starting at
known samples. The JSON gives those starts and where FFmpeg's decoded audio
actually starts each beep (AAC and Opus smear the onset a little; it must stay
within 1 ms).

FFmpeg (LGPL/GPL) only runs here as a tool. Nothing of it ships in the app
and none of its code is copied.

Run from workspaces/video (needs the pinned FFmpeg below; Ubuntu 24.04's
`apt install ffmpeg` gives exactly these versions):
    python3 tools/video_fixtures.py test/fixtures          # rewrite the files
    python3 tools/video_fixtures.py --check test/fixtures  # rebuild in a temp folder, compare byte for byte
Commit the media files, their .luma.gz decoded-luma files and oracle.json.
"""

import gzip
import hashlib
import json
import math
import re
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

# The same versions give byte-identical files. Others are refused: a newer
# encoder may make different (still valid) files, and the committed oracle
# would then disagree with a rebuild for no real reason.
PINNED = {
    "ffmpeg": "7:6.1.1-3ubuntu5",
    "libavcodec60": "7:6.1.1-3ubuntu5",
    "libavformat60": "7:6.1.1-3ubuntu5",
    "libswscale7": "7:6.1.1-3ubuntu5",
    "libx264-164": "2:0.164.3108+git31e19f9-1",
    "libvpx9": "1.14.0-1ubuntu2.3",
    "libaom3": "3.8.2-2ubuntu0.2",
    "libopus0": "1.4-1build1",
    "libx265-199": "3.5-2build1",
}
FFMPEG_VERSION = "6.1.1-3ubuntu5"

SAMPLE_RATE = 48_000
BEEP_HZ = 1_000
BEEP_SAMPLES = 2_400  # 50 ms
BEEP_LEVEL = 0.5
ONSET_TOLERANCE = SAMPLE_RATE // 1000  # 1 ms
DARK, LIGHT = 16, 235  # video-range black and white in Y
MIN_W, MIN_H = 16, 8  # smaller frames carry no pattern (4 x 2 pixel cells at the least)


# ---------------------------------------------------------------- the pattern

def crc4(value12: int) -> int:
    """CRC-4 (x^4 + x + 1) of a 12-bit number, highest bit first, start 0."""
    reg = value12 << 4
    for bit in range(15, 3, -1):
        if reg & (1 << bit):
            reg ^= 0b10011 << (bit - 4)
    return reg & 0xF


def word_for(number: int) -> int:
    assert 0 <= number < 4096
    return number | ((crc4(number) ^ 0b1010) << 12)


def cells(width: int, height: int):
    cw, ch = width // 4, height // 4
    for index in range(16):
        r, c = divmod(index, 4)
        yield index, c * cw, r * ch, cw, ch


def draw_yuv420(number: int, width: int, height: int) -> bytes:
    """One raw yuv420p frame: the pattern in Y (black outside the cells), grey chroma."""
    y = bytearray([DARK]) * (width * height)
    if width >= MIN_W and height >= MIN_H:
        word = word_for(number)
        for index, x0, y0, cw, ch in cells(width, height):
            if word >> index & 1:
                for row in range(y0, y0 + ch):
                    y[row * width + x0: row * width + x0 + cw] = bytes([LIGHT]) * cw
    else:
        # Too small for the pattern: the frame number shows as a grey level so
        # frames still differ (the number is not read back from these).
        y = bytearray([DARK + (number * 37) % (LIGHT - DARK)]) * (width * height)
    chroma = ((width + 1) // 2) * ((height + 1) // 2)
    return bytes(y) + bytes([128]) * (2 * chroma)


def read_number(luma: bytes, width: int, height: int):
    """The second, independent reader. None when no number can be read."""
    if width < MIN_W or height < MIN_H:
        return None
    word = 0
    for index, x0, y0, cw, ch in cells(width, height):
        xs = range(x0 + cw // 4, x0 + cw - cw // 4)
        ys = range(y0 + ch // 4, y0 + ch - ch // 4)
        total = sum(luma[row * width + col] for row in ys for col in xs)
        mean = total / (len(xs) * len(ys))
        if mean >= 160:
            word |= 1 << index
        elif mean > 96:
            return None
    number = word & 0xFFF
    return number if (word >> 12) == (crc4(number) ^ 0b1010) else None


# ---------------------------------------------------------------- the audio

def beeps_s16(seconds: float, starts) -> bytes:
    total = round(seconds * SAMPLE_RATE)
    samples = [0] * total
    for start in starts:
        for k in range(BEEP_SAMPLES):
            if start + k < total:
                samples[start + k] = round(32767 * BEEP_LEVEL * math.sin(2 * math.pi * BEEP_HZ * k / SAMPLE_RATE))
    return struct.pack(f"<{total}h", *samples)


def onsets(pcm: bytes, expected):
    """Where each beep starts in decoded audio: the first sample within 5 ms
    either side of the expected start whose size passes a quarter of the beep's
    level. The codecs' smearing before a beep stays well under that."""
    values = struct.unpack(f"<{len(pcm) // 2}h", pcm)
    found = []
    for start in expected:
        lo, hi = max(0, start - 240), min(len(values), start + 240)
        hit = next((i for i in range(lo, hi) if abs(values[i]) > 32767 * BEEP_LEVEL / 4), None)
        found.append(hit)
    return found


# ---------------------------------------------------------------- the files

# Each case: name, video (or None), audio (or None), FFmpeg output options.
# video: width, height, rate as "num/den", frame count, and optionally "pts"
# (an FFmpeg setpts expression for variable frame rate, in whole 90 kHz ticks
# so nothing is rounded).
CASES = [
    {
        "file": "h264-bframes-aac.mp4",
        "why": "H.264 with B-frames (stored out of order) and AAC with its 1024 priming samples",
        "video": {"w": 64, "h": 48, "rate": "30/1", "frames": 60},
        "audio": {"seconds": 2.0, "beeps": [4800, 37529]},
        "args": ["-c:v", "libx264", "-preset", "medium", "-crf", "28", "-bf", "3", "-g", "30",
                 "-c:a", "aac", "-b:a", "64k"],
    },
    {
        "file": "h264-edit-list.mp4",
        "why": "an MP4 edit list that trims the start: 0.5 s cut by stream copy from the B-frame file, so frames 0-14 are stored but hidden",
        "trim_of": "h264-bframes-aac.mp4",
        "trim": 0.5,
        "first_frame": 15,
    },
    {
        "file": "h264-vfr.mp4",
        "why": "variable frame rate, as phones record: 30 fps for 20 frames, then 20 fps, then one long 0.25 s gap",
        "video": {"w": 64, "h": 48, "rate": "30/1", "frames": 40,
                  "pts": "if(lt(N,20),N*3000,60000+(N-20)*4500)+if(gt(N,34),18000,0)"},
        "args": ["-c:v", "libx264", "-preset", "medium", "-crf", "28", "-bf", "2", "-fps_mode", "passthrough", "-enc_time_base:v", "1/90000",
                 "-video_track_timescale", "90000"],
    },
    {
        "file": "h264-2997.mp4",
        "why": "29.97 fps (30000/1001), no audio",
        "video": {"w": 64, "h": 48, "rate": "30000/1001", "frames": 45},
        "args": ["-c:v", "libx264", "-preset", "medium", "-crf", "28", "-bf", "3", "-g", "15"],
    },
    {
        "file": "h264-rotate-90.mp4",
        "why": "rotation metadata: a display matrix turning the picture 90 degrees (the pixels are stored unturned)",
        "rotate_of": "h264-2997.mp4",
        "rotation": 90,
    },
    {
        "file": "h264-long-gop.mp4",
        "why": "a long GOP: one keyframe every 10 s (5 fps, 12 s)",
        "video": {"w": 64, "h": 48, "rate": "5/1", "frames": 60},
        "args": ["-c:v", "libx264", "-preset", "medium", "-crf", "28", "-bf", "3",
                 "-g", "50", "-keyint_min", "50", "-sc_threshold", "0"],
    },
    {
        "file": "vp9-opus.webm",
        "why": "VP9 and Opus (312 samples of pre-skip) in WebM",
        "video": {"w": 64, "h": 48, "rate": "25/1", "frames": 50},
        "audio": {"seconds": 2.0, "beeps": [4800, 61237]},
        "args": ["-c:v", "libvpx-vp9", "-crf", "30", "-b:v", "0", "-g", "25", "-deadline", "good", "-cpu-used", "4",
                 "-c:a", "libopus", "-b:a", "48k"],
    },
    {
        "file": "vp9-17x9.webm",
        "why": "an odd size, 17 x 9 (4 x 2 pixel cells)",
        "video": {"w": 17, "h": 9, "rate": "10/1", "frames": 20},
        "args": ["-c:v", "libvpx-vp9", "-crf", "10", "-b:v", "0", "-g", "10", "-deadline", "good", "-cpu-used", "4"],
    },
    {
        "file": "vp9-1x1.webm",
        "why": "the smallest size, 1 x 1 (too small for the pattern: its frames are grey levels)",
        "video": {"w": 1, "h": 1, "rate": "10/1", "frames": 10},
        "args": ["-c:v", "libvpx-vp9", "-crf", "10", "-b:v", "0", "-g", "10", "-deadline", "good", "-cpu-used", "4"],
    },
    {
        "file": "av1.webm",
        "why": "AV1 in WebM",
        "video": {"w": 64, "h": 48, "rate": "24/1", "frames": 24},
        "args": ["-c:v", "libaom-av1", "-crf", "35", "-b:v", "0", "-cpu-used", "8", "-g", "12",
                 "-row-mt", "0", "-tiles", "1x1"],
    },
    {
        "file": "aac-no-video.mp4",
        "why": "audio only (AAC), no video",
        "audio": {"seconds": 3.0, "beeps": [4800, 37529, 96001]},
        "args": ["-c:a", "aac", "-b:a", "64k"],
    },
    # F1c2: codec settings, colour and fragmented MP4.
    {
        "file": "h264-frag-aac.mp4",
        "why": "fragmented MP4 as streamed or recorded in pieces: an empty movie box, then a fragment (moof + mdat) from each keyframe, each track fragment giving its own base data offset; B-frames and AAC",
        "video": {"w": 64, "h": 48, "rate": "30/1", "frames": 60},
        "audio": {"seconds": 2.0, "beeps": [4800, 37529]},
        # An empty movie box has no edit list, so AAC's 1024 priming samples
        # are not cut and every beep decodes 1024 samples late.
        "audio_late": 1024,
        "args": ["-c:v", "libx264", "-preset", "medium", "-crf", "28", "-bf", "3", "-g", "15",
                 "-c:a", "aac", "-b:a", "64k", "-movflags", "frag_keyframe+empty_moov"],
    },
    {
        "file": "h264-frag-moof-base.mp4",
        "why": "fragmented MP4 whose sample data offsets count from each moof (default-base-is-moof), with negative composition offsets (trun version 1) instead of an edit list",
        "video": {"w": 64, "h": 48, "rate": "25/1", "frames": 30},
        "args": ["-c:v", "libx264", "-preset", "medium", "-crf", "28", "-bf", "2", "-g", "10",
                 "-movflags", "frag_keyframe+empty_moov+default_base_moof+negative_cts_offsets"],
    },
    {
        "file": "hevc-opus.mp4",
        "why": "HEVC (hvc1, its parameter sets in hvcC) and Opus in MP4 (dOps)",
        "video": {"w": 64, "h": 48, "rate": "25/1", "frames": 25},
        "audio": {"seconds": 1.0, "beeps": [4800, 28801]},
        "args": ["-c:v", "libx265", "-preset", "medium", "-crf", "30", "-x265-params", "log-level=error:pools=1:frame-threads=1",
                 "-tag:v", "hvc1", "-c:a", "libopus", "-b:a", "48k"],
    },
    {
        "file": "h264-colr-full.mp4",
        "why": "colour tagged in a colr box: BT.709 primaries, transfer and matrix, full range",
        "video": {"w": 64, "h": 48, "rate": "25/1", "frames": 10},
        "args": ["-c:v", "libx264", "-preset", "medium", "-crf", "28", "-color_primaries", "bt709", "-color_trc", "bt709",
                 "-colorspace", "bt709", "-color_range", "pc"],
    },
    {
        "file": "aac-96k-stereo.mp4",
        "why": "AAC at 96 kHz, stereo: the sample entry's 16.16 rate can't hold 96000 (FFmpeg writes 0), so the true rate comes from the AudioSpecificConfig",
        "audio": {"seconds": 1.0, "beeps": [4800, 28801]},
        "args": ["-ar", "96000", "-ac", "2", "-c:a", "aac", "-b:a", "96k"],
    },
    {
        "file": "vp9.mp4",
        "why": "VP9 in MP4 (vpcC: profile, level, bit depth, chroma, colour)",
        "video": {"w": 64, "h": 48, "rate": "25/1", "frames": 10},
        "args": ["-c:v", "libvpx-vp9", "-crf", "30", "-b:v", "0", "-g", "10", "-deadline", "good", "-cpu-used", "4"],
    },
    {
        "file": "av1.mp4",
        "why": "AV1 in MP4 (av1C with its sequence header)",
        "video": {"w": 64, "h": 48, "rate": "24/1", "frames": 12},
        "args": ["-c:v", "libaom-av1", "-crf", "35", "-b:v", "0", "-cpu-used", "8", "-g", "12",
                 "-row-mt", "0", "-tiles", "1x1"],
    },
]

BITEXACT = ["-threads", "1", "-fflags", "+bitexact", "-flags:v", "+bitexact", "-flags:a", "+bitexact", "-map_metadata", "-1"]


def run(args, data: bytes | None = None) -> bytes:
    done = subprocess.run(args, input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    if done.returncode != 0:
        raise SystemExit(f"{' '.join(args)}\n{done.stderr.decode(errors='replace')[-2000:]}")
    return done.stdout


def ffmpeg(*args, data: bytes | None = None) -> bytes:
    return run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-threads", "1", *args], data)


def check_versions() -> None:
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise SystemExit("ffmpeg and ffprobe are needed (Ubuntu 24.04: apt install ffmpeg).")
    banner = run(["ffmpeg", "-hide_banner", "-version"]).decode().splitlines()[0]
    if banner.split()[2] != FFMPEG_VERSION:
        raise SystemExit(f"FFmpeg {FFMPEG_VERSION} is pinned; this is: {banner}")
    have = {}
    if shutil.which("dpkg-query"):
        out = run(["dpkg-query", "-W", "-f", "${Package} ${Version}\n", *PINNED]).decode()
        have = dict(line.split(" ", 1) for line in out.splitlines() if " " in line)
    wrong = {name: have.get(name) for name, version in PINNED.items() if have.get(name) != version}
    if wrong:
        raise SystemExit(f"Pinned library versions differ (have {wrong}); pinned: {PINNED}")


def write_case(case, out: Path, scratch: Path) -> None:
    path = out / case["file"]
    if "trim_of" in case:
        ffmpeg("-y", "-ss", str(case["trim"]), "-i", str(out / case["trim_of"]), "-map", "0:v", "-c", "copy",
               *BITEXACT, str(path))
        return
    if "rotate_of" in case:
        ffmpeg("-y", "-display_rotation", str(case["rotation"]), "-i", str(out / case["rotate_of"]), "-c", "copy",
               *BITEXACT, str(path))
        return
    inputs, maps = [], []
    if case.get("video"):
        v = case["video"]
        raw = b"".join(draw_yuv420(n, v["w"], v["h"]) for n in range(v["frames"]))
        video_raw = scratch / "video.yuv"
        video_raw.write_bytes(raw)
        inputs += ["-f", "rawvideo", "-pix_fmt", "yuv420p", "-video_size", f"{v['w']}x{v['h']}",
                   "-framerate", v["rate"], "-i", str(video_raw)]
        maps += ["-map", f"{len(maps) // 2}:v"]
        if "pts" in v:
            maps += ["-vf", "settb=1/90000,setpts=" + v["pts"].replace(",", "\\,")]
    if case.get("audio"):
        a = case["audio"]
        audio_raw = scratch / "audio.pcm"
        audio_raw.write_bytes(beeps_s16(a["seconds"], a["beeps"]))
        inputs += ["-f", "s16le", "-ar", str(SAMPLE_RATE), "-ac", "1", "-i", str(audio_raw)]
        maps += ["-map", f"{sum(1 for m in maps if m == '-map')}:a"]
    ffmpeg("-y", *inputs, *maps, *case["args"], *BITEXACT, str(path))


# ---------------------------------------------------------------- the reading

def probe(path: Path, *args) -> dict:
    return json.loads(run(["ffprobe", "-v", "error", "-of", "json", *args, str(path)]))


def extradata(dump):
    """FFmpeg's hex dump ("00000000: 0164 000a ...  .d..") as one hex string."""
    if not dump:
        return None
    lines = [line for line in dump.splitlines() if line.strip()]
    if not lines:
        return None
    return "".join(re.match(r"^[0-9a-f]{8}: ((?:[0-9a-f]{2,4} ?)+)", line).group(1).replace(" ", "") for line in lines)


def fraction(text: str) -> list:
    num, den = text.split("/")
    return [int(num), int(den)]


def read_case(case, out: Path) -> dict:
    path = out / case["file"]
    info = probe(path, "-show_format", "-show_streams", "-show_data")
    packets = probe(path, "-show_packets", "-show_entries", "packet=stream_index,pts,dts,duration,flags,size,pos")["packets"]
    record = {
        "file": case["file"],
        "why": case["why"],
        "bytes": path.stat().st_size,
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "format": info["format"]["format_name"],
        "streams": [],
    }
    for stream in info["streams"]:
        index, kind = stream["index"], stream["codec_type"]
        entry = {
            "index": index,
            "type": kind,
            "codec": stream["codec_name"],
            "timeBase": fraction(stream["time_base"]),
            "startPts": stream.get("start_pts"),
            "durationTs": int(stream["duration_ts"]) if "duration_ts" in stream else None,
            # F1c2: the sample entry's code, FFmpeg's profile and level, the
            # codec configuration it hands its decoder (extradata) and colour.
            "codecTag": stream["codec_tag_string"],
            "profile": stream.get("profile"),
            "level": stream.get("level"),
            "extradata": extradata(stream.get("extradata")),
            "colour": {key: stream.get("color_" + key) for key in ("range", "space", "transfer", "primaries")},
            "packets": [
                {"pts": p.get("pts"), "dts": p.get("dts"), "duration": p.get("duration"),
                 "key": "K" in p["flags"], "discard": "D" in p["flags"], "size": int(p["size"]),
                 "pos": int(p["pos"]) if p.get("pos") not in (None, "N/A") else None}
                for p in packets if p["stream_index"] == index
            ],
        }
        if kind == "video":
            entry.update(read_video(case, path, stream, index))
        else:
            entry.update(read_audio(case, path, stream, index))
        record["streams"].append(entry)
    return record


def read_video(case, path: Path, stream, index: int) -> dict:
    w, h = stream["width"], stream["height"]
    rotation = next((s.get("rotation") for s in stream.get("side_data_list", []) if "rotation" in s), 0)
    frames = probe(path, "-select_streams", str(index), "-show_frames",
                   "-show_entries", "frame=pts,duration,key_frame,pict_type")["frames"]
    # FFmpeg's decoded pixels, unturned (rotation is metadata, not pixels).
    raw = ffmpeg("-noautorotate", "-i", str(path), "-map", f"0:{index}", "-f", "rawvideo", "-pix_fmt", "yuv420p",
                 "-fps_mode", "passthrough", "pipe:")
    md5s = [line.split(",")[-1].strip() for line in ffmpeg(
        "-noautorotate", "-i", str(path), "-map", f"0:{index}", "-fps_mode", "passthrough", "-f", "framemd5", "pipe:"
    ).decode().splitlines() if not line.startswith("#")]
    size = w * h + 2 * ((w + 1) // 2) * ((h + 1) // 2)
    assert len(raw) == size * len(frames) == size * len(md5s), (case["file"], len(raw), len(frames), len(md5s))
    luma = b"".join(raw[k * size: k * size + w * h] for k in range(len(frames)))
    first = case.get("first_frame", 0)
    ids = []
    for k in range(len(frames)):
        expected = first + k if (w >= MIN_W and h >= MIN_H) else None
        got = read_number(luma[k * w * h:(k + 1) * w * h], w, h)
        if got != expected:
            raise SystemExit(f"{case['file']} frame {k}: the pattern reads {got}, expected {expected}")
        ids.append(expected)
    (path.parent / (path.name + ".luma.gz")).write_bytes(gzip.compress(luma, compresslevel=9, mtime=0))
    return {
        "width": w,
        "height": h,
        "pixFmt": stream["pix_fmt"],
        "rFrameRate": fraction(stream["r_frame_rate"]),
        "avgFrameRate": fraction(stream["avg_frame_rate"]),
        "rotation": rotation,
        "hasBFrames": stream.get("has_b_frames", 0),
        "lumaFile": path.name + ".luma.gz",
        "frames": [
            {"pts": f.get("pts"), "duration": f.get("duration"), "key": f["key_frame"] == 1,
             "type": f["pict_type"], "id": ids[k], "md5": md5s[k]}
            for k, f in enumerate(frames)
        ],
    }


def read_audio(case, path: Path, stream, index: int) -> dict:
    pcm = ffmpeg("-i", str(path), "-map", f"0:{index}", "-f", "s16le", "-ac", "1", "-ar", str(SAMPLE_RATE), "pipe:")
    late = case.get("audio_late", 0)
    starts = case["audio"]["beeps"]
    found = onsets(pcm, [start + late for start in starts])
    for want, got in zip(starts, found):
        if got is None or abs(got - late - want) > ONSET_TOLERANCE:
            raise SystemExit(f"{case['file']}: beep at {want} decoded at {got}, more than 1 ms off")
    return {
        "sampleRate": int(stream["sample_rate"]),
        "channels": stream["channels"],
        "initialPadding": stream.get("initial_padding", 0),
        "decodedSamples": len(pcm) // 2,
        "late": late,
        "beeps": [{"start": want, "decodedStart": got} for want, got in zip(starts, found)],
    }


def build(out: Path) -> None:
    check_versions()
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as scratch:
        for case in CASES:
            write_case(case, out, Path(scratch))
    records = [read_case(case, out) for case in CASES]
    total = sum(r["bytes"] for r in records) + sum((out / (r["file"] + ".luma.gz")).stat().st_size
                                                     for r in records if any(s["type"] == "video" for s in r["streams"]))
    oracle = {
        "about": "FFmpeg's own reading of each test file (tools/video_fixtures.py). Times are in each stream's timeBase ticks.",
        "ffmpeg": FFMPEG_VERSION,
        "libraries": PINNED,
        "pattern": {"cells": "4 x 4, cell (r, c) = bit 4r + c, white = 1", "numberBits": 12,
                    "check": "CRC-4 x^4+x+1 of the 12 bits, XOR 0b1010, in bits 12-15", "minSize": [MIN_W, MIN_H]},
        "beep": {"hz": BEEP_HZ, "samples": BEEP_SAMPLES, "level": BEEP_LEVEL, "sampleRate": SAMPLE_RATE},
        "totalBytes": total,
        "files": records,
    }
    if total > 2_000_000:
        raise SystemExit(f"the fixtures come to {total} bytes, over the 2 MB budget")
    text = json.dumps(oracle, indent=1)
    # One packet or frame to a line: any {...} holding no other bracket.
    text = re.sub(r"\{\n\s*([^{}\[\]]*?)\n\s*\}", lambda m: "{" + re.sub(r"\n\s*", " ", m.group(1)) + "}", text)
    (out / "oracle.json").write_text(text + "\n")


def check(out: Path) -> None:
    """Rebuilds everything in a temp folder and compares it byte for byte with `out`."""
    with tempfile.TemporaryDirectory() as fresh:
        build(Path(fresh))
        names = sorted(p.name for p in Path(fresh).iterdir())
        committed = sorted(p.name for p in out.iterdir())
        if names != committed:
            raise SystemExit(f"different files: rebuilt {names}, committed {committed}")
        differ = [n for n in names if (Path(fresh) / n).read_bytes() != (out / n).read_bytes()]
        if differ:
            raise SystemExit(f"not byte-identical on a rebuild: {differ}")
    print(f"{len(names)} files byte-identical on a rebuild")


if __name__ == "__main__":
    if sys.argv[1] == "--check":
        check(Path(sys.argv[2]))
    else:
        build(Path(sys.argv[1]))
