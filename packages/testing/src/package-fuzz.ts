// Fuzzing project packages as Open reads them (.spindle plan PR 3): good packages broken in ways a zip reader gets
// wrong, built by knowing the zip's structure (entries with lying sizes, bad CRC-32s, unknown compression methods,
// "../" and case-twin names, zip64 markers, overlapping entries, data descriptors, nested zips, ratio bombs), damaged as
// a disk or a download damages a file (bytes flipped, the file cut, blocks zeroed or copied), and good packages whose
// history text is broken JSON (a key twice, nesting 257 deep, a huge string, invalid UTF-8, a byte order mark, NaN).
// The rule every case is held to (`packageOutcome`): Open either gives the original history byte for byte, or refuses
// with a PackageRefused naming one error code (or, for a history that unpacks fine but doesn't read as a project,
// projectFromJson's own refusal), inside a time budget. Never a crash of another kind, a hang, or "opened but different".

import { notKeptWords, PackageRefused, projectFromJson, projectToJson, readProjectFile, type DataReader, type Project } from "@fission/core";
import { assembleZip, crc32, ERROR_CODES, PACKAGE_MEDIA_TYPE, PLAIN_MEDIA_TYPE, plainToPackage, sha256Hex, type RawZipEntry } from "@fission/open-format";
import { seeded, type SeededRandom } from "./index.ts";
import { numbersIn, READERS, toBits } from "./project-fuzz.ts";

const enc = new TextEncoder();
const below = (r: SeededRandom, n: number) => Math.floor(r.next() * n);
const pick = <T>(r: SeededRandom, xs: readonly T[]): T => xs[below(r, xs.length)];

/** A stored entry, its CRC-32 and size right. */
const stored = (name: string | Uint8Array, data: Uint8Array): RawZipEntry => ({ name, method: 0, crc: crc32(data), uncompressedSize: data.length, data });

/** DEFLATE (raw) of `data`, as the browser's own compressor writes it. */
export async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const out = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export interface PackageSpec {
  history: Uint8Array;
  /** Parts after the history: path, role, media type, bytes, more manifest fields. */
  parts?: { path: string; role: string; mediaType: string; data: Uint8Array; extra?: Record<string, unknown> }[];
}

/** The manifest of a good package holding `spec` (sizes and SHA-256s from the bytes). */
export async function manifestOf(spec: PackageSpec): Promise<Uint8Array> {
  const parts = [{ path: "project.json", role: "history", mediaType: PLAIN_MEDIA_TYPE, data: spec.history }, ...(spec.parts ?? [])];
  const listed = [];
  for (const p of parts) listed.push({ path: p.path, role: p.role, mediaType: p.mediaType, size: p.data.length, sha256: await sha256Hex(p.data), ...(("extra" in p && p.extra) || {}) });
  const manifest = {
    format: "spindlelabs-project", version: "0.1", minReaderVersion: "0.1",
    generator: { name: "SpindleLabs package fuzzer", version: "1" },
    units: { length: "mm", angle: "deg", axes: "right-handed, Z up" },
    document: { id: "fuzz-1", revision: "r1", title: "Fuzz", created: "2026-12-16T00:00:00Z", modified: "2026-12-16T00:00:00Z", licence: "none" },
    extensionsUsed: [], extensionsRequired: [], parts: listed,
  };
  return enc.encode(`${JSON.stringify(manifest, null, 2)}\n`);
}

/** The entries of a good package holding `spec`, every one stored, in the spec's order. */
export async function goodEntries(spec: PackageSpec): Promise<RawZipEntry[]> {
  return [
    stored("mimetype", enc.encode(PACKAGE_MEDIA_TYPE)),
    stored("manifest.json", await manifestOf(spec)),
    stored("project.json", spec.history),
    ...(spec.parts ?? []).map((p) => stored(p.path, p.data)),
  ];
}

/** Ways to break a package's zip structure: each changes the entries in one way a reader might trust. */
export const STRUCTURE_BREAKS = [
  "lying uncompressed size", "lying compressed size", "bad CRC-32", "unknown compression method", "../ name", "case-twin name",
  "zip64 marker sizes", "zip64 extra field", "data descriptor", "extra field on mimetype", "deflated mimetype", "entries swapped",
  "entry dropped", "entry repeated", "deflate data cut", "encrypted flag", "absolute name", "backslash name",
] as const;
export type StructureBreak = (typeof STRUCTURE_BREAKS)[number];

/** `entries` broken by `kind` (at a seeded entry where it matters). */
export async function breakStructure(r: SeededRandom, entries: RawZipEntry[], kind: StructureBreak): Promise<RawZipEntry[]> {
  const out = entries.map((e) => ({ ...e }));
  const k = below(r, out.length);
  const e = out[k];
  const nameOf = (x: RawZipEntry) => (typeof x.name === "string" ? x.name : new TextDecoder().decode(x.name));
  switch (kind) {
    case "lying uncompressed size": e.uncompressedSize = pick(r, [0, e.uncompressedSize + 1, Math.max(0, e.uncompressedSize - 1), 0x7fffffff, below(r, 1 << 20)]); break;
    case "lying compressed size": e.compressedSize = pick(r, [0, e.data.length + 1, Math.max(0, e.data.length - 1), 0x7fffffff]); break;
    case "bad CRC-32": e.crc = (e.crc ^ (1 << below(r, 32))) >>> 0; break;
    case "unknown compression method": e.method = pick(r, [1, 6, 9, 12, 14, 93, 95, 99]); break;
    case "../ name": e.name = pick(r, ["../project.json", "a/../../x", "..", "./x"]); break;
    case "case-twin name": {
      const other = out[(k + 1 + below(r, out.length - 1)) % out.length];
      e.name = nameOf(other).toUpperCase() === nameOf(other) ? nameOf(other).toLowerCase() : nameOf(other).toUpperCase();
      break;
    }
    case "zip64 marker sizes": e.uncompressedSize = 0xffffffff; e.compressedSize = 0xffffffff; break;
    case "zip64 extra field": e.localExtra = new Uint8Array([0x01, 0x00, 0x10, 0x00, ...new Uint8Array(16)]); e.centralExtra = e.localExtra; break;
    case "data descriptor": e.flags = (e.flags ?? 0) | 0x08; e.trailer = new Uint8Array([0x50, 0x4b, 0x07, 0x08, ...new Uint8Array(12)]); break;
    case "extra field on mimetype": out[0].localExtra = new Uint8Array([0xca, 0xfe, 0x00, 0x00]); break;
    case "deflated mimetype": out[0].method = 8; out[0].data = await deflateRaw(out[0].data); break;
    case "entries swapped": {
      const j = (k + 1) % out.length;
      [out[k], out[j]] = [out[j], out[k]];
      break;
    }
    case "entry dropped": out.splice(k, 1); break;
    case "entry repeated": out.splice(k, 0, { ...e }); break;
    case "deflate data cut": {
      const z = await deflateRaw(e.data);
      e.method = 8;
      e.data = z.subarray(0, below(r, z.length));
      break;
    }
    case "encrypted flag": e.flags = (e.flags ?? 0) | 0x01; break;
    case "absolute name": e.name = pick(r, ["/project.json", "C:/project.json", "c:x"]); break;
    case "backslash name": e.name = "cache\\brep.json"; break;
  }
  return out;
}

/** Ways to damage a file's bytes, as a disk, a download or an editor damages one. */
export const BYTE_DAMAGE = ["flip a byte", "flip several bytes", "cut short", "zero a block", "copy a block", "insert bytes", "delete bytes"] as const;
export type ByteDamage = (typeof BYTE_DAMAGE)[number];

export function damageBytes(r: SeededRandom, bytes: Uint8Array, kind: ByteDamage): Uint8Array {
  const at = below(r, bytes.length);
  const len = 1 + below(r, 64);
  const out = bytes.slice();
  switch (kind) {
    case "flip a byte": out[at] ^= 1 + below(r, 255); return out;
    case "flip several bytes": for (let i = 0; i < 2 + below(r, 6); i++) out[below(r, out.length)] ^= 1 + below(r, 255); return out;
    case "cut short": return bytes.slice(0, at);
    case "zero a block": out.fill(0, at, at + len); return out;
    case "copy a block": out.set(bytes.subarray(below(r, bytes.length), below(r, bytes.length) + len).subarray(0, out.length - at), at); return out;
    case "insert bytes": return new Uint8Array([...bytes.subarray(0, at), ...Array.from({ length: len }, () => below(r, 256)), ...bytes.subarray(at)]);
    case "delete bytes": return new Uint8Array([...bytes.subarray(0, at), ...bytes.subarray(at + len)]);
  }
}

/** Ways to break the history's JSON while the package around it stays good (its size and SHA-256 made to match). */
export const JSON_BREAKS = ["key twice", "nesting 257 deep", "huge string", "invalid UTF-8", "byte order mark", "NaN as text", "Infinity as text", "1e400", "trailing comma", "cut short"] as const;
export type JsonBreak = (typeof JSON_BREAKS)[number];

export function breakJson(r: SeededRandom, text: string, kind: JsonBreak): Uint8Array {
  const at = text.indexOf("{") + 1;
  const insert = (s: string) => enc.encode(`${text.slice(0, at)}${s}${text.slice(at)}`);
  switch (kind) {
    case "key twice": return insert('"name": "a", "name": "b",');
    case "nesting 257 deep": return insert(`"deep": ${"[".repeat(256)}${"]".repeat(256)},`);
    case "huge string": return insert(`"big": "${"x".repeat(1 + below(r, 2_000_000))}",`);
    case "invalid UTF-8": {
      const b = enc.encode(text);
      const bad = pick(r, [[0xff], [0xc0, 0x80], [0xed, 0xa0, 0x80], [0xe2, 0x82]]);
      return new Uint8Array([...b.subarray(0, at), 0x22, ...bad, 0x22, 0x3a, 0x31, 0x2c, ...b.subarray(at)]); // "<bad>":1,
    }
    case "byte order mark": return new Uint8Array([0xef, 0xbb, 0xbf, ...enc.encode(text)]);
    case "NaN as text": return insert('"x": NaN,');
    case "Infinity as text": return insert('"x": -Infinity,');
    case "1e400": return insert('"x": 1e400,');
    case "trailing comma": return enc.encode(text.replace(/\}\s*$/, ",}"));
    case "cut short": return enc.encode(text.slice(0, below(r, text.length)));
  }
}

export type Outcome =
  | { kind: "same"; notes: string }
  | { kind: "refused"; code: string }
  | { kind: "history refused"; message: string }
  | { kind: "different"; detail: string }
  | { kind: "crash"; detail: string }
  | { kind: "too slow"; ms: number };

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * What Open makes of `bytes`, against the history the undamaged file holds (`original`; null when the history itself
 * was changed on purpose, so any history that reads is fine): the outcomes the rule allows are "same", "refused" and
 * "history refused"; "different", "crash" and "too slow" break it.
 */
export async function packageOutcome(bytes: Uint8Array, original: Uint8Array | null, readers: readonly DataReader[] = READERS, budgetMs = 2000, open: typeof readProjectFile = readProjectFile): Promise<Outcome> {
  const start = performance.now();
  let outcome: Outcome;
  try {
    const read = await open(bytes);
    projectFromJson(read.history, readers); // a file cut to its first few bytes reads as plain, and is refused here
    if (original !== null && !sameBytes(read.history, original)) outcome = { kind: "different", detail: `history ${read.history.length} bytes, was ${original.length}` };
    else outcome = { kind: "same", notes: notKeptWords(read.notKept) };
  } catch (e) {
    if (e instanceof PackageRefused) {
      outcome = (ERROR_CODES as readonly string[]).includes(e.code) && /\(error code [a-z0-9-]+\)$/.test(e.message) ? { kind: "refused", code: e.code } : { kind: "crash", detail: `bad refusal: ${e.message}` };
    } else if (e instanceof Error && e.constructor === Error && /^(not a SpindleLabs project|can't open)/.test(e.message)) {
      outcome = { kind: "history refused", message: e.message };
    } else outcome = { kind: "crash", detail: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
  }
  const ms = performance.now() - start;
  return ms > budgetMs && outcome.kind !== "crash" && outcome.kind !== "different" ? { kind: "too slow", ms } : outcome;
}

export interface PackageFuzzResult {
  cases: number;
  counts: Record<string, number>;
  /** Each case that broke the rule, with the file that broke it (to save and replay). */
  failures: { seed: bigint; case: number; what: string; outcome: Outcome; bytes: Uint8Array }[];
}

/**
 * One seeded round: `cases` damaged packages of `history` (a real project's plain text), a third each broken in
 * structure, in bytes and in the history's JSON. Counts outcomes by kind ("refused:<code>" per code) and lists every
 * case that broke the rule with its seed and number, so it replays.
 */
export async function packageFuzzRound(seed: bigint, cases: number, history: Uint8Array, readers: readonly DataReader[] = READERS): Promise<PackageFuzzResult> {
  const r = seeded(seed);
  const good = await goodEntries({ history });
  const goodBytes = assembleZip(good);
  const text = new TextDecoder().decode(history);
  const counts: Record<string, number> = {};
  const failures: PackageFuzzResult["failures"] = [];
  for (let i = 0; i < cases; i++) {
    const family = i % 3;
    let bytes: Uint8Array;
    let what: string;
    let original: Uint8Array | null = history;
    if (family === 0) {
      const kind = pick(r, STRUCTURE_BREAKS);
      bytes = assembleZip(await breakStructure(r, good, kind));
      what = kind;
    } else if (family === 1) {
      const kind = pick(r, BYTE_DAMAGE);
      bytes = damageBytes(r, goodBytes, kind);
      what = kind;
    } else {
      const kind = pick(r, JSON_BREAKS);
      bytes = assembleZip(await goodEntries({ history: breakJson(r, text, kind) }));
      what = `history JSON: ${kind}`;
      original = null;
    }
    const outcome = await packageOutcome(bytes, original, readers);
    const key = outcome.kind === "refused" ? `refused:${outcome.code}` : outcome.kind;
    counts[key] = (counts[key] ?? 0) + 1;
    if (outcome.kind === "different" || outcome.kind === "crash" || outcome.kind === "too slow") failures.push({ seed, case: i, what, outcome, bytes });
  }
  return { cases, counts, failures };
}

/**
 * numbersRoundTrip through a package (.spindle plan PR 3): saves `project` as plain text, wraps it with plainToPackage,
 * opens the package as Open does (readProjectFile, then projectFromJson on the history), and saves again. null when the
 * history part is the plain text byte for byte, every number of the project comes back identical (Object.is), and the
 * second save is the first byte for byte; otherwise what went wrong.
 */
export async function numbersThroughPackage(project: Project, readers: readonly DataReader[] = READERS): Promise<{ kind: string; detail: string } | null> {
  const first = projectToJson(project);
  const read = await readProjectFile(await plainToPackage(first));
  if (read.kind !== "package") return { kind: "the package was not read as a package", detail: read.kind };
  if (!sameBytes(read.history, enc.encode(first))) return { kind: "the history part is not the plain file byte for byte", detail: "" };
  const opened = projectFromJson(read.history, readers);
  const was = new Map(numbersIn(project));
  for (const [path, x] of numbersIn(opened)) {
    if (!was.has(path)) continue;
    const before = was.get(path)!;
    if (!Object.is(before, x)) return { kind: "a number changed through a package", detail: `${path}: ${toBits(before).toString(16)} came back ${toBits(x).toString(16)}` };
    was.delete(path);
  }
  if (was.size) return { kind: "a number was lost through a package", detail: [...was.keys()].slice(0, 5).join(", ") };
  if (projectToJson(opened) !== first) return { kind: "the save after opening the package is not the first byte for byte", detail: "" };
  return null;
}
