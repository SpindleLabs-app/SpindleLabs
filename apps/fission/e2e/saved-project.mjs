// What a saved project file holds, for the browser checks (.spindle plan PR 4): Save writes a .spindle package (a zip:
// "mimetype" stored first, manifest.json, then the history part, docs/open-format/spec.md), and File > Save as plain
// JSON the history alone. projectText gives the history's text either way, so a check reads a saved design as before.
// Its own small zip reader on node:zlib, written apart from the app's (packages/open-format), so a check doesn't trust
// the code it checks; the Python judge (packages/testing/judge/package_judge.py) is the full second reader.
import { inflateRawSync } from "node:zlib";

/** True when `bytes` start "PK\x03\x04" (a package), as Open tells them apart. */
export const isPackage = (bytes) => bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;

/** A package's entries in their stored order: { name, data } with data unpacked (stored or deflated). Throws on anything else. */
export function packageEntries(bytes) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error("not a zip: no end record");
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error("bad central header");
    const method = buf.readUInt16LE(at + 10);
    const packed = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28);
    const skip = nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString("utf8", at + 46, at + 46 + nameLength);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + packed);
    if (method !== 0 && method !== 8) throw new Error(`${name}: compression method ${method}`);
    out.push({ name, data: method === 0 ? Buffer.from(raw) : inflateRawSync(raw) });
    at += 46 + skip;
  }
  return out;
}

/** A package's manifest, parsed. */
export const manifestOf = (bytes) => JSON.parse(packageEntries(bytes).find((e) => e.name === "manifest.json").data.toString("utf8"));

/** The history part's exact bytes of a package, or the whole file when it is plain. */
export function historyBytes(bytes) {
  if (!isPackage(bytes)) return Buffer.from(bytes);
  const entries = packageEntries(bytes);
  const manifest = JSON.parse(entries.find((e) => e.name === "manifest.json").data.toString("utf8"));
  const path = manifest.parts.find((p) => p.role === "history").path;
  return entries.find((e) => e.name === path).data;
}

/** The saved design's text: a package's history part, or a plain file as it is. */
export const projectText = (bytes) => historyBytes(bytes).toString("utf8");
