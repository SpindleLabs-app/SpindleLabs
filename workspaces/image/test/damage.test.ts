// A picture's data checked before the browser decodes it (damage.ts, bug-reports #53).
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { checkPicture, pngDataLength, withoutColourProfile } from "../src/damage.ts";
import { ImageError } from "../src/errors.ts";
import { chunk, exifApp1, idat, iend, ihdr, jfif, jpeg, phys, png, segment, sof, sos } from "./helpers.ts";

const refused = (p: Promise<void>, format: string) => assert.rejects(p, (e) => e instanceof ImageError && e.code === "damaged" && e.message === `The picture in this ${format} file is damaged or cut short, so it can't be opened.`);
/** 3 × 2 RGBA, 8 bits: each row is a filter byte and 3 × 4 bytes, so 2 × 13 = 26 bytes. */
const rows = (n = 26) => [...deflateSync(new Uint8Array(n))];

test("hand-worked: how many bytes a PNG's rows unpack to", () => {
  assert.equal(pngDataLength(3, 2, 8, 6, 0), 26); // 2 × (1 + 3 × 4)
  assert.equal(pngDataLength(10, 3, 1, 0, 0), 9); // 10 one-bit pixels take 2 bytes: 3 × (1 + 2)
  assert.equal(pngDataLength(5, 1, 16, 2, 0), 31); // 1 + 5 × 3 × 2
  // 8 × 8 grey interlaced. The passes' sizes are 1×1, 1×1, 2×1, 2×2, 4×2, 4×4, 8×4, so 2 + 2 + 3 + 2·3 + 2·5 + 4·5 + 4·9 = 79.
  assert.equal(pngDataLength(8, 8, 8, 0, 1), 79);
  // 1 × 1 interlaced: only the first pass has a pixel.
  assert.equal(pngDataLength(1, 1, 8, 0, 1), 2);
  assert.equal(pngDataLength(1, 1, 8, 5, 0), null); // no such colour type
});

test("a whole PNG passes, in one piece of data or several; one byte short of its last row is refused", async () => {
  await checkPicture(png(ihdr(3, 2), phys(1000, 1000, 1), chunk("IDAT", rows()), iend()), "png");
  const z = rows();
  await checkPicture(png(ihdr(3, 2), chunk("IDAT", z.slice(0, 5)), chunk("IDAT", []), chunk("IDAT", z.slice(5)), iend()), "png");
  await refused(checkPicture(png(ihdr(3, 2), chunk("IDAT", rows(25)), iend()), "png"), "PNG");
});

test("a PNG's garbage data, broken checksum, data cut off and missing data are each refused; a bad checksum on a note is not", async () => {
  await refused(checkPicture(png(ihdr(3, 2), chunk("IDAT", new Array(40).fill(0x55)), iend()), "png"), "PNG"); // an honest checksum over garbage
  await refused(checkPicture(png(ihdr(3, 2), idat(), iend()), "png"), "PNG");
  await refused(checkPicture(png(ihdr(3, 2), chunk("IDAT", rows(), 1), iend()), "png"), "PNG");
  await refused(checkPicture(png(ihdr(3, 2), iend()), "png"), "PNG");
  const whole = png(ihdr(3, 2), chunk("IDAT", rows()), iend());
  await refused(checkPicture(whole.slice(0, whole.length - 20), "png"), "PNG"); // inside the IDAT chunk
  await checkPicture(whole.slice(0, whole.length - 12), "png"); // only the end marker is missing: every row is there
  await checkPicture(png(ihdr(3, 2), chunk("tEXt", [65, 0, 66], 1), chunk("IDAT", rows()), iend()), "png");
});

test("a JPEG runs to its end marker: half of one is refused, and an end marker inside a segment or before any scan doesn't count", async () => {
  const data = [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]; // a stuffed FF and a restart marker are data
  const whole = jpeg(jfif(1, 96, 96), sof(3, 2), sos(), data);
  await checkPicture(whole, "jpeg");
  await checkPicture(new Uint8Array([...whole, 1, 2, 3]), "jpeg"); // what follows the picture is not its
  await checkPicture(jpeg(sof(3, 2), sos(), data, segment(0xc4, [1, 2]), sos(), data), "jpeg"); // progressive: tables and a second scan
  await refused(checkPicture(whole.slice(0, whole.length - 2), "jpeg"), "JPEG");
  await refused(checkPicture(whole.slice(0, whole.length - 5), "jpeg"), "JPEG");
  // A thumbnail's own FF D9 in an APP1 segment, then cut off in the scan.
  const thumb = jpeg(segment(0xe1, [0xff, 0xd8, 0xff, 0xd9]), sof(3, 2), sos(), data);
  await refused(checkPicture(thumb.slice(0, thumb.length - 2), "jpeg"), "JPEG");
  await refused(checkPicture(jpeg(sof(3, 2)), "jpeg"), "JPEG");
});

test("colour profiles and gamma go, everything else stays byte for byte, and a file with none is handed back itself", () => {
  const plain = png(ihdr(3, 2), phys(1000, 1000, 1), chunk("IDAT", rows()), iend());
  assert.equal(withoutColourProfile(plain, "png"), plain);
  const tagged = png(ihdr(3, 2), chunk("gAMA", [0, 1, 0x86, 0xa0]), phys(1000, 1000, 1), chunk("iCCP", [65, 0, 0, 1]), chunk("IDAT", rows()), iend());
  assert.deepEqual(withoutColourProfile(tagged, "png"), plain);
  const icc = segment(0xe2, [...[..."ICC_PROFILE"].map((c) => c.charCodeAt(0)), 0, 1, 1, 9, 9]);
  const other = segment(0xe2, [77, 80, 70, 0]); // another kind of APP2 is kept
  const scan = [0x12, 0x34];
  assert.deepEqual(withoutColourProfile(jpeg(jfif(1, 96, 96), icc, other, exifApp1(6), icc, sof(3, 2), sos(), scan), "jpeg"), jpeg(jfif(1, 96, 96), other, exifApp1(6), sof(3, 2), sos(), scan));
});

test("seeded: any cut of a whole file is refused or whole, never thrown past ImageError", async () => {
  let s = 52;
  const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const p = png(ihdr(3, 2), chunk("gAMA", [0, 1, 0x86, 0xa0]), chunk("IDAT", rows()), iend());
  const j = jpeg(jfif(1, 96, 96), sof(3, 2), sos(), [1, 2, 0xff, 0, 3]);
  for (let i = 0; i < 600; i++) {
    const [whole, format] = i % 2 ? ([p, "png"] as const) : ([j, "jpeg"] as const);
    const b = whole.slice(0, 2 + Math.floor(rnd() * (whole.length - 1)));
    if (rnd() < 0.7) b[2 + Math.floor(rnd() * (b.length - 2))] = Math.floor(rnd() * 256);
    withoutColourProfile(b, format);
    await checkPicture(b, format).catch((e) => assert.ok(e instanceof ImageError, `case ${i}: ${e}`));
  }
});
