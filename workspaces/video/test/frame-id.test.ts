// F1b (FT2): the frame-number reader. Hand-worked words first (the working
// beside each), then the check bits against every single and double flip,
// then refusals each with its own code, then seeded random frames, then
// every decoded frame of every oracle fixture, as is and with one block
// flipped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { VideoError, type VideoErrorCode } from "../src/index.ts";
import {
  DARK_AT, LIGHT_AT, MAX_NUMBER, MIN_HEIGHT, MIN_WIDTH, type Picture,
  cell, crc4, drawFrameId, numberFrom, readFrameId, wordFor,
} from "./frame-id.ts";

const fixtures = new URL("./fixtures/", import.meta.url);
const oracle = JSON.parse(readFileSync(new URL("oracle.json", fixtures), "utf8"));

function refuses(run: () => unknown, code: VideoErrorCode): void {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof VideoError, `expected a VideoError, got ${String(error)}`);
    assert.equal(error.code, code, error.message);
    assert.ok(error.message.length > 20 && !/undefined|NaN/.test(error.message), error.message);
    return true;
  });
}

function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const luma = (width: number, height: number, data: Uint8Array, stride?: number): Picture => ({ width, height, data, format: "luma", stride });

/** Sets cell `index`'s middle half to `value` (a copy). */
function paint(data: Uint8Array, width: number, height: number, index: number, value: number): Uint8Array {
  const out = data.slice();
  const { inner } = cell(index, width, height);
  for (let y = inner.y; y < inner.y + inner.h; y++) out.fill(value, y * width + inner.x, y * width + inner.x + inner.w);
  return out;
}

// --------------------------------------------------------------- hand-worked

test("hand-worked: the check bits of 0, 1, 6 and 4095", () => {
  // 0: 0 shifted up 4 is 0, so the CRC is 0; XOR 1010 gives 1010: bits 13 and 15 light.
  assert.equal(crc4(0), 0);
  assert.equal(wordFor(0), 0b1010_0000_0000_0000);
  // 1: 1 0000 divided by 1 0011 leaves 0011 = 3; 0011 XOR 1010 = 1001: bits 0, 12 and 15.
  assert.equal(crc4(1), 0b0011);
  assert.equal(wordFor(1), 0b1001_0000_0000_0001);
  // 6 = 110: 110 0000 XOR 100 1100 (1 0011 moved up 2) = 10 1100; XOR 10 0110 (moved up 1) = 1010,
  // the CRC; 1010 XOR 1010 = 0000, so 6 is the one number below 16 whose check cells are all dark.
  assert.equal(crc4(6), 0b1010);
  assert.equal(wordFor(6), 0b0000_0000_0000_0110);
  // 4095: every data bit light. Its CRC is 1110 (x^15 + ... + x^4 mod x^4 + x + 1); XOR 1010 = 0100.
  assert.equal(crc4(4095), 0b1110);
  assert.equal(wordFor(4095), 0b0100_1111_1111_1111);
});

test("hand-worked: a 16 × 8 frame of 1 has light 4 × 2 cells at (0, 0), (3, 0) and (3, 3) only", () => {
  // Cells are 16/4 = 4 wide and 8/4 = 2 tall; word 1001 0000 0000 0001 lights bits 0, 12 and 15:
  // bit 0 = row 0 column 0, bit 12 = row 3 column 0, bit 15 = row 3 column 3.
  const frame = drawFrameId(1, 16, 8, 0, 255);
  const lit: string[] = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) if (frame[y * 16 + x] === 255) lit.push(`${x},${y}`);
  const expected: string[] = [];
  for (const [cx, cy] of [[0, 0], [0, 3], [3, 3]]) {
    for (let y = cy * 2; y < cy * 2 + 2; y++) for (let x = cx * 4; x < cx * 4 + 4; x++) expected.push(`${x},${y}`);
  }
  assert.deepEqual(lit.sort(), expected.sort());
  assert.equal(readFrameId(luma(16, 8, frame)), 1);
});

test("hand-worked: cell rectangles and their middle halves, with the leftover edge outside every cell", () => {
  // 17 × 9: cells 4 × 2; middle half from 1 in to 1 from the far side across (4/4 = 1), whole cell down (2/4 = 0).
  assert.deepEqual(cell(0, 17, 9), { x: 0, y: 0, w: 4, h: 2, inner: { x: 1, y: 0, w: 2, h: 2 } });
  assert.deepEqual(cell(15, 17, 9), { x: 12, y: 6, w: 4, h: 2, inner: { x: 13, y: 6, w: 2, h: 2 } });
  // 64 × 48: cells 16 × 12, middle half 8 × 6 starting 4 and 3 in.
  assert.deepEqual(cell(6, 64, 48), { x: 32, y: 12, w: 16, h: 12, inner: { x: 36, y: 15, w: 8, h: 6 } });
  // Column 16 and row 8 of a 17 × 9 frame belong to no cell: garbage there changes nothing.
  const frame = drawFrameId(77, 17, 9);
  for (let y = 0; y < 9; y++) frame[y * 17 + 16] = 128;
  frame.fill(200, 8 * 17, 9 * 17);
  assert.equal(readFrameId(luma(17, 9, frame)), 77);
});

test("hand-worked: RGBA levels are BT.601 luma in 256ths: (77 R + 150 G + 29 B) >> 8", () => {
  // Cell 3 of 9 (= 1001) is light. Paint all of cell 3's middle half one colour, in RGBA:
  //   white  (77 + 150 + 29) × 255 >> 8 = 255          light, reads 9
  //   yellow (77 + 150) × 255 >> 8 = 57,885 >> 8 = 226  light, reads 9
  //   cyan   (150 + 29) × 255 >> 8 = 45,645 >> 8 = 178  light, reads 9
  //   green  150 × 255 >> 8 = 38,250 >> 8 = 149        unclear (between 96 and 160)
  //   magenta (77 + 29) × 255 >> 8 = 27,030 >> 8 = 105 unclear
  //   red    77 × 255 >> 8 = 76, blue 29 × 255 >> 8 = 28: dark, so cell 3 flips and the check refuses
  const base = drawFrameId(9, 16, 8, 0, 255);
  const { inner } = cell(3, 16, 8);
  const paintRgba = (rgb: [number, number, number]) => {
    const data = new Uint8Array(16 * 8 * 4);
    for (let k = 0; k < 16 * 8; k++) data.set([base[k], base[k], base[k], 255], 4 * k);
    for (let y = inner.y; y < inner.y + inner.h; y++) for (let x = inner.x; x < inner.x + inner.w; x++) data.set(rgb, 4 * (y * 16 + x));
    return { width: 16, height: 8, data, format: "rgba" } as const;
  };
  for (const rgb of [[255, 255, 255], [255, 255, 0], [0, 255, 255]] as const) assert.equal(readFrameId(paintRgba([...rgb])), 9, String(rgb));
  for (const rgb of [[0, 255, 0], [255, 0, 255]] as const) refuses(() => readFrameId(paintRgba([...rgb])), "frame-id-unclear");
  for (const rgb of [[255, 0, 0], [0, 0, 255]] as const) refuses(() => readFrameId(paintRgba([...rgb])), "frame-id-check");
});

test("hand-worked: rows past the fourth row of cells are never read, even where a fifth row would fit", () => {
  // 16 × 11: cells are 4 × 2 (11 / 4 rounds down to 2), so rows 8, 9 and 10 are outside every cell.
  // A fifth row of cells would cover rows 8 and 9 there; lighting them must change nothing.
  const frame = new Uint8Array(16 * 11).fill(16);
  frame.set(drawFrameId(300, 16, 8));
  frame.fill(235, 16 * 8);
  assert.equal(readFrameId(luma(16, 11, frame)), 300);
});

// --------------------------------------------------------------- the check

test("every number round-trips, and every single flipped bit of every number is refused", () => {
  for (let n = 0; n <= MAX_NUMBER; n++) {
    const word = wordFor(n);
    assert.equal(numberFrom(word), n);
    for (let bit = 0; bit < 16; bit++) refuses(() => numberFrom(word ^ (1 << bit)), "frame-id-check");
  }
});

test("of all pairs of flipped bits only 11 with 12 slips through, for every number", () => {
  for (let n = 0; n <= MAX_NUMBER; n++) {
    const word = wordFor(n);
    for (let i = 0; i < 16; i++) {
      for (let j = i + 1; j < 16; j++) {
        const flipped = word ^ (1 << i) ^ (1 << j);
        const passes = (flipped >>> 12) === (crc4(flipped & 0xfff) ^ 0b1010);
        assert.equal(passes, i === 11 && j === 12, `number ${n}, bits ${i} and ${j}`);
      }
    }
  }
});

test("all-dark and all-light frames are refused by the check, never read as a number", () => {
  // All dark: number 0 with check 0000, but 0's check is 1010. All light: 4095 with 1111, but 4095's is 0100.
  refuses(() => readFrameId(luma(64, 48, new Uint8Array(64 * 48).fill(16))), "frame-id-check");
  refuses(() => readFrameId(luma(64, 48, new Uint8Array(64 * 48).fill(235))), "frame-id-check");
});

// --------------------------------------------------------------- refusals

test("refusals: too small, too short a buffer, unclear cells, numbers out of range", () => {
  refuses(() => readFrameId(luma(15, 8, new Uint8Array(15 * 8))), "frame-id-too-small");
  refuses(() => readFrameId(luma(16, 7, new Uint8Array(16 * 7))), "frame-id-too-small");
  refuses(() => readFrameId(luma(1, 1, new Uint8Array(1))), "frame-id-too-small");
  refuses(() => readFrameId(luma(16.5, 8, new Uint8Array(200))), "frame-id-too-small");
  const good = drawFrameId(9, 16, 8);
  assert.equal(readFrameId(luma(16, 8, good)), 9);
  refuses(() => readFrameId(luma(16, 8, good.subarray(0, 16 * 8 - 1))), "frame-id-buffer");
  refuses(() => readFrameId(luma(16, 8, good, 15)), "frame-id-buffer");
  refuses(() => readFrameId(luma(16, 8, good, 16.5)), "frame-id-buffer");
  refuses(() => readFrameId({ width: 16, height: 8, data: new Uint8Array(16 * 8 * 4 - 1), format: "rgba" }), "frame-id-buffer");
  // Exactly long enough with a stride: the last row needs only its own width.
  const padded = new Uint8Array(20 * 7 + 16);
  for (let y = 0; y < 8; y++) padded.set(good.subarray(y * 16, y * 16 + 16), y * 20);
  assert.equal(readFrameId(luma(16, 8, padded, 20)), 9);
  for (const [value, ok] of [[DARK_AT, true], [DARK_AT + 1, false], [LIGHT_AT - 1, false], [LIGHT_AT, true]] as const) {
    // Cell 3 of 9 (= 1001) is light; cell 1 is dark. Set cell 1 to the edge levels.
    const frame = paint(good, 16, 8, 1, value);
    if (ok) {
      value === DARK_AT ? assert.equal(readFrameId(luma(16, 8, frame)), 9) : refuses(() => readFrameId(luma(16, 8, frame)), "frame-id-check");
    } else refuses(() => readFrameId(luma(16, 8, frame)), "frame-id-unclear");
  }
  for (const bad of [-1, 4096, 1.5, Number.NaN]) assert.throws(() => wordFor(bad), new RangeError(`a frame number is 0 to 4095, not ${bad}`));
  assert.throws(() => drawFrameId(1, 15, 8), new RangeError("the pattern needs at least 16 × 8"));
  assert.throws(() => drawFrameId(1, 16, 7), new RangeError("the pattern needs at least 16 × 8"));
  // An RGBA row needs 4 bytes a pixel: a stride of 2 bytes a pixel is refused even with bytes to spare.
  refuses(() => readFrameId({ width: 16, height: 8, data: new Uint8Array(16 * 8 * 4), format: "rgba", stride: 32 }), "frame-id-buffer");
});

// --------------------------------------------------------------- seeded

test("seeded: random numbers, sizes, levels, noise and padded rows read back, in luma and in RGBA", () => {
  const next = random(0x1b);
  for (let run = 0; run < 400; run++) {
    const width = MIN_WIDTH + Math.floor(next() * 300);
    const height = MIN_HEIGHT + Math.floor(next() * 200);
    const n = Math.floor(next() * (MAX_NUMBER + 1));
    const dark = Math.floor(next() * 40);
    const light = 215 + Math.floor(next() * 41);
    const clean = drawFrameId(n, width, height, dark, light);
    // Noise of up to ±50 on every pixel can't move a cell's mean past the bands (dark ≤ 39 + 50 < 97 ... ≥ 165 > 159).
    const stride = width + Math.floor(next() * 5);
    const noisy = new Uint8Array(stride * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) noisy[y * stride + x] = Math.max(0, Math.min(255, clean[y * width + x] + Math.round((next() - 0.5) * 100)));
    }
    assert.equal(readFrameId(luma(width, height, noisy, stride)), n, `run ${run}`);
    const rgba = new Uint8Array(width * height * 4);
    const tint = Math.floor(next() * 3); // grey, or grey with one channel nudged
    for (let k = 0; k < width * height; k++) {
      rgba.fill(clean[k], 4 * k, 4 * k + 3);
      if (tint) rgba[4 * k + tint] = Math.min(255, clean[k] + 10);
      rgba[4 * k + 3] = 255;
    }
    assert.equal(readFrameId({ width, height, data: rgba, format: "rgba" }), n, `run ${run} rgba`);
  }
});

test("seeded: a frame of one number with one cell set to the other level never reads as any number", () => {
  const next = random(0x2c);
  for (let run = 0; run < 2000; run++) {
    const n = Math.floor(next() * (MAX_NUMBER + 1));
    const index = Math.floor(next() * 16);
    const frame = drawFrameId(n, 64, 48);
    const lit = (wordFor(n) >> index) & 1;
    refuses(() => readFrameId(luma(64, 48, paint(frame, 64, 48, index, lit ? 16 : 235))), "frame-id-check");
  }
});

// --------------------------------------------------------------- the fixtures

const videoStreams = oracle.files.flatMap((file: any) =>
  file.streams.filter((s: any) => s.type === "video").map((s: any) => ({ file: file.file, stream: s })));

test("every decoded frame of every fixture reads back its own number (FFmpeg's pixels)", () => {
  let read = 0;
  for (const { file, stream } of videoStreams) {
    const { width, height } = stream;
    const pixels = gunzipSync(readFileSync(new URL(stream.lumaFile, fixtures)));
    assert.equal(pixels.length, width * height * stream.frames.length, file);
    stream.frames.forEach((frame: any, k: number) => {
      const picture = luma(width, height, pixels.subarray(k * width * height, (k + 1) * width * height));
      if (width < MIN_WIDTH || height < MIN_HEIGHT) {
        assert.equal(frame.id, null, file);
        refuses(() => readFrameId(picture), "frame-id-too-small");
      } else {
        assert.equal(readFrameId(picture), frame.id, `${file} frame ${k}`);
        read++;
      }
    });
  }
  // 60 + 45 + 40 + 45 + 45 + 60 + 50 + 20 + 24 frames, then F1c2's 60 + 30 + 25 + 10 + 10 + 12:
  // every fixture with a pattern (not the 1 × 1).
  assert.equal(read, 536);
});

test("every decoded frame of every fixture with any one block flipped is refused, not misread", () => {
  let tried = 0;
  for (const { stream } of videoStreams) {
    const { width, height } = stream;
    if (width < MIN_WIDTH || height < MIN_HEIGHT) continue;
    const pixels = gunzipSync(readFileSync(new URL(stream.lumaFile, fixtures)));
    stream.frames.forEach((frame: any, k: number) => {
      const data = pixels.subarray(k * width * height, (k + 1) * width * height);
      for (let index = 0; index < 16; index++) {
        const lit = (wordFor(frame.id) >> index) & 1;
        refuses(() => readFrameId(luma(width, height, paint(data, width, height, index, lit ? 16 : 235))), "frame-id-check");
        tried++;
      }
    });
  }
  assert.equal(tried, 16 * 536);
});
