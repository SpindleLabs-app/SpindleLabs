// F1c1: the box layer under the MP4 reader (src/mp4/boxes.ts), field by field.
import { test } from "node:test";
import assert from "node:assert/strict";
import { boxHeader, children, Cursor, type Box } from "../src/mp4/boxes.ts";
import { VideoError } from "../src/errors.ts";
import { box, cc, concat, u32, u64, zeros } from "./mp4-build.ts";

const refused = (code: string, message: string) => (e: unknown) => e instanceof VideoError && e.code === code && e.message === message;

test("box headers: 32-bit size, 64-bit size, size 0 = to the end of the space", () => {
  // At file offset 100, inside a space ending at 140: an 8-byte "free" box.
  const bytes = concat(u32(8), cc("free"), u32(1), cc("mdat"), u64(24), zeros(8), u32(0), cc("skip"));
  assert.deepEqual(boxHeader(bytes, 100, 140, 100), { type: "free", start: 100, body: 108, end: 108 });
  // A 64-bit size: the header is 16 bytes, read from inside `bytes` (base 100, local offset 8).
  assert.deepEqual(boxHeader(bytes, 108, 140, 100), { type: "mdat", start: 108, body: 124, end: 132 });
  // Size 0 runs to the space's end.
  assert.deepEqual(boxHeader(bytes, 132, 140, 100), { type: "skip", start: 132, body: 140, end: 140 });
  assert.deepEqual(children(bytes, 100, 140, 100).map((b) => [b.type, b.end]), [["free", 108], ["mdat", 132], ["skip", 140]]);
});

test("box headers: a 64-bit size exactly to the end is fine, one byte more is refused", () => {
  const bytes = concat(u32(1), cc("mdat"), u64(20), zeros(4));
  assert.equal(boxHeader(bytes, 0, 20, 0).end, 20);
  assert.throws(() => boxHeader(bytes, 0, 19, 0), refused("mp4-box-size", 'The "mdat" box at byte 0 says it is 20 bytes long, past the end of the space it is in (19 bytes left).'));
  assert.throws(() => boxHeader(bytes, 0, 15, 0), refused("mp4-box-short", 'The "mdat" box at byte 0 is cut short: its 64-bit size needs 16 header bytes and 15 are left.'));
  const over = concat(u32(1), cc("mdat"), u64(21), zeros(5));
  assert.throws(() => boxHeader(over, 0, 20, 0), refused("mp4-box-size", 'The "mdat" box at byte 0 says it is 21 bytes long, past the end of the space it is in (20 bytes left).'));
  // Past 2^53: still refused, not wrapped.
  const huge = concat(u32(1), cc("mdat"), u64(2n ** 63n), zeros(4));
  assert.throws(() => boxHeader(huge, 0, 20, 0), (e: unknown) => e instanceof VideoError && e.code === "mp4-box-size");
});

test("a cursor reads big-endian fields and refuses any read past its box's end, with exact numbers", () => {
  // A box at file offset 50: header 8, then a 12-byte body.
  const bytes = concat(u32(20), cc("test"), u32(0x01020304), u32(0xfffffffe), u32(0x41424344));
  const b: Box = { type: "test", start: 50, body: 58, end: 70 };
  const c = new Cursor(bytes, b, 50);
  assert.equal(c.left, 12);
  assert.equal(c.u8(), 1);
  assert.equal(c.u16(), 0x0203);
  assert.equal(c.u8(), 4);
  assert.equal(c.at, 62);
  assert.equal(c.i32(), -2);
  assert.equal(c.fourcc(), "ABCD");
  assert.equal(c.left, 0);
  assert.throws(() => c.u8(), refused("mp4-box-short", 'The "test" box at byte 50 is cut short: it needs 1 more bytes at byte 70 and has 0.'));
  const d = new Cursor(bytes, b, 50);
  d.skip(10);
  assert.throws(() => d.u32(), refused("mp4-box-short", 'The "test" box at byte 50 is cut short: it needs 4 more bytes at byte 68 and has 2.'));
  assert.throws(() => d.table(1, 3), refused("mp4-box-short", 'The "test" box at byte 50 is cut short: it lists 1 entries of 3 bytes and holds 2 bytes.'));
  d.table(1, 2);
  const v = new Cursor(bytes, b, 50);
  assert.deepEqual(v.versionFlags(), { version: 1, flags: 0x020304 });
});

test("64-bit fields: exact up to 2^53 − 1, ±Infinity past it", () => {
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  const bytes = concat(u64(max), u64(max + 1n), u64(-max), u64(-max - 1n), u64(max), u64(max + 1n));
  const c = new Cursor(bytes, { type: "test", start: -8, body: 0, end: 48 }, 0);
  assert.equal(c.u64(), Number.MAX_SAFE_INTEGER);
  assert.equal(c.u64(), Infinity);
  assert.equal(c.i64(), -Number.MAX_SAFE_INTEGER);
  assert.equal(c.i64(), -Infinity);
  assert.equal(c.i64(), Number.MAX_SAFE_INTEGER);
  assert.equal(c.i64(), Infinity);
  // A 64-bit float.
  const f = new Uint8Array(8);
  new DataView(f.buffer).setFloat64(0, 44100.5);
  assert.equal(new Cursor(f, { type: "test", start: -8, body: 0, end: 8 }, 0).f64(), 44100.5);
});

test("a whole box built by the helper reads back through children", () => {
  const bytes = concat(box("a   ", box("bb  ", zeros(2))), box("c~~~"));
  const outer = children(bytes, 0, bytes.length, 0);
  assert.deepEqual(outer.map((b) => [b.type, b.start, b.end]), [["a   ", 0, 18], ["c~~~", 18, 26]]);
  assert.deepEqual(children(bytes, outer[0].body, outer[0].end, 0).map((b) => [b.type, b.body, b.end]), [["bb  ", 16, 18]]);
});
