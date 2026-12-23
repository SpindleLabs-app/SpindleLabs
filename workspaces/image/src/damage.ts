// Whether a picture's data is whole, checked before the browser decodes it (bug-reports #53): Chromium refuses a damaged
// file, but WebKit and Firefox hand back a blank or half-drawn picture and say nothing, and that replaced the one open.
// PNG: every critical chunk's checksum, and that the image data unpacks to all the rows the header promises. JPEG: that
// the picture runs to its end marker, so a half-downloaded one is refused; garbage inside a JPEG's own compressed data
// has no checksum to fail, and is not found here.
//
// Also takes out what tells a browser to change the colours (a colour profile, a gamma tag): WebKit applies them even when asked
// not to, so the same file gave other pixel numbers there.

import { ImageError } from "./errors.ts";
import { crc32, type PhysicalSize } from "./physical-size.ts";

const u16 = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u32 = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;

const damaged = (format: PhysicalSize["format"]) => new ImageError("damaged", `The picture in this ${format.toUpperCase()} file is damaged or cut short, so it can't be opened.`);

interface Chunk {
  type: string;
  /** Where the chunk starts (its length), its data starts, and the chunk ends (after its checksum). */
  start: number;
  data: number;
  end: number;
}

/** A PNG's chunks up to IEND, or up to one that runs past the end of the file. */
function chunksOf(b: Uint8Array): Chunk[] {
  const out: Chunk[] = [];
  let pos = 8;
  while (pos + 12 <= b.length) {
    const length = u32(b, pos);
    const type = String.fromCharCode(b[pos + 4], b[pos + 5], b[pos + 6], b[pos + 7]);
    const end = pos + 12 + length;
    if (length > 0x7fffffff || end > b.length) break;
    out.push({ type, start: pos, data: pos + 8, end });
    if (type === "IEND") break;
    pos = end;
  }
  return out;
}

/** Samples a pixel for each PNG colour type (PNG spec 11.2.2). */
const SAMPLES: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** Adam7's seven passes: first column, first row, column step, row step (PNG spec 8.2). */
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] as const;

/** How many bytes a PNG's image data unpacks to: each row is a filter byte and its pixels packed into whole bytes. Null for a header no PNG has. */
export function pngDataLength(width: number, height: number, depth: number, colour: number, interlace: number): number | null {
  const samples = SAMPLES[colour];
  if (samples === undefined || ![1, 2, 4, 8, 16].includes(depth) || interlace > 1) return null;
  const size = (w: number, h: number) => (w === 0 || h === 0 ? 0 : h * (1 + Math.ceil((w * samples * depth) / 8)));
  if (interlace === 0) return size(width, height);
  return ADAM7.reduce((sum, [x, y, dx, dy]) => sum + size(Math.ceil((width - x) / dx), Math.ceil((height - y) / dy)), 0);
}

/** Whether `parts`, one zlib stream in pieces, unpacks to at least `want` bytes; what comes after them doesn't matter. */
async function unpacksTo(parts: readonly Uint8Array[], want: number): Promise<boolean> {
  const stream = new Blob([...parts] as BlobPart[]).stream().pipeThrough(new DecompressionStream("deflate"));
  const reader = stream.getReader();
  let got = 0;
  try {
    while (got < want) {
      const { done, value } = await reader.read();
      if (done) return false;
      got += value.length;
    }
    return true;
  } catch {
    return false; // not zlib data, or it breaks off before the last row
  } finally {
    reader.cancel().catch(() => {}); // the rest is never read
  }
}

async function checkPng(b: Uint8Array): Promise<void> {
  const chunks = chunksOf(b);
  // A type starting with a capital is one the picture can't be drawn without (PNG spec 5.4).
  for (const c of chunks) if (/^[A-Z]/.test(c.type) && crc32(b, c.start + 4, c.end - 4) !== u32(b, c.end - 4)) throw damaged("png");
  const idat = chunks.filter((c) => c.type === "IDAT").map((c) => b.subarray(c.data, c.end - 4));
  const head = chunks[0];
  if (head?.type !== "IHDR" || idat.length === 0) throw damaged("png");
  const want = pngDataLength(u32(b, head.data), u32(b, head.data + 4), b[head.data + 8], b[head.data + 9], b[head.data + 12]);
  if (want === null) throw damaged("png");
  if (typeof DecompressionStream === "undefined") return; // a browser without it: the checksums alone
  if (!(await unpacksTo(idat, want))) throw damaged("png");
}

/** Whether a JPEG holds a scan and runs on to its end marker (JPEG spec B.1.1.2, B.2): anything after that is not the picture's. */
function jpegEnds(b: Uint8Array): boolean {
  let scanned = false;
  let pos = 2;
  for (;;) {
    pos = b.indexOf(0xff, pos); // in a scan, anything up to the next marker is its data
    if (pos < 0 || pos + 1 >= b.length) return false;
    const marker = b[pos + 1];
    if (marker === 0xff) pos += 1; // a fill byte
    else if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) pos += 2; // an FF in the data, and markers with no length
    else if (marker === 0xd9) return scanned;
    else {
      if (pos + 4 > b.length) return false;
      if (marker === 0xda) scanned = true;
      pos += 2 + Math.max(2, u16(b, pos + 2)); // a segment is stepped over whole: a thumbnail's end marker inside one is not the picture's
    }
  }
}

/** Throws an `ImageError` ("damaged") when the picture's data is not whole. Call with a file whose headers have been read (physical-size.ts). */
export async function checkPicture(bytes: Uint8Array, format: PhysicalSize["format"]): Promise<void> {
  if (format === "png") return checkPng(bytes);
  if (!jpegEnds(bytes)) throw damaged("jpeg");
}

/** PNG chunks that change the colours: a profile, a gamma, the primaries, and which standard space the numbers are in. */
const COLOUR_CHUNKS = new Set(["iCCP", "gAMA", "cHRM", "sRGB", "cICP"]);
const ICC = [..."ICC_PROFILE\0"].map((c) => c.charCodeAt(0));

/** The file without what tells a browser to change its colours, so every browser decodes the numbers stored; the same array when there is nothing to take out. */
export function withoutColourProfile(b: Uint8Array, format: PhysicalSize["format"]): Uint8Array {
  const cut: [number, number][] = [];
  if (format === "png") {
    for (const c of chunksOf(b)) if (COLOUR_CHUNKS.has(c.type)) cut.push([c.start, c.end]);
  } else {
    let pos = 2;
    while (pos + 4 <= b.length && b[pos] === 0xff) {
      const marker = b[pos + 1];
      if (marker === 0xff) {
        pos += 1;
        continue;
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        pos += 2;
        continue;
      }
      if (marker === 0xda || marker === 0xd9) break; // profiles come before the scan
      const end = pos + 2 + u16(b, pos + 2);
      if (end > b.length || end < pos + 4) break;
      if (marker === 0xe2 && end - pos - 4 >= ICC.length && ICC.every((c, i) => b[pos + 4 + i] === c)) cut.push([pos, end]);
      pos = end;
    }
  }
  if (cut.length === 0) return b;
  const out = new Uint8Array(b.length - cut.reduce((n, [from, to]) => n + to - from, 0));
  let at = 0;
  let from = 0;
  for (const [start, end] of [...cut, [b.length, b.length]]) {
    out.set(b.subarray(from, start), at);
    at += start - from;
    from = end;
  }
  return out;
}
