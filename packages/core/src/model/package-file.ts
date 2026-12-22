// Opening .spindle packages (.spindle plan PR 3, docs/open-format/spec.md): a project file is either plain JSON (what
// SpindleLabs saves today) or a zip package, told apart by its first bytes. A package is read by the open format's
// reference reader (@fission/open-format readPackage), which refuses anything breaking a rule with one error code; its
// history part's exact bytes are then opened as a plain file is (projectFromJson). The design is always rebuilt from its
// history, so a cache can never change what opens: a fresh mesh cache is handed back only to be compared with the
// rebuild (.spindle plan PR 5), and Save writes one afresh from what is drawn. The solid cache (brep.json, PR 5c) is
// the kernel's exact text of the bodies drawn: written on Save, handed back on open to be compared with the rebuild's.
// Saving writes a package (.spindle plan PR 4, writeProjectFile below): an opened package's own things (licence,
// author, remix sources, view, add-on parts, unknown manifest fields) are carried into the next save of it.

import {
  brepProblem, decodeMeshCache, encodeMeshCache, parseStrictJsonBytes, sourceProblem, FORMAT_NAME, FormatError, identify, MESH_DATA_PATH, MeshCacheError, MAX_TITLE, PLAIN_MEDIA_TYPE, READER_VERSION, readPackage, sha256Hex, UNITS, writePackage,
  type CacheSource, type FormatErrorCode, type Manifest, type MeshBody, type PartEntry, type ReadMeshCache, type ReadResult,
} from "@fission/open-format";

/** A package refused: `code` is the open format's error code (one per rule), the message says it in plain words. */
export class PackageRefused extends Error {
  readonly code: FormatErrorCode;
  constructor(code: FormatErrorCode, words: string) {
    super(`can't open this package: ${words} (error code ${code})`);
    this.name = "PackageRefused";
    this.code = code;
  }
}

/** What each refusal says to someone opening the file (spec section 3 onwards). Every code has its words. */
export const REFUSAL_WORDS: Readonly<Record<FormatErrorCode, string>> = {
  "not-package": "it is not a zip package",
  truncated: "the file is cut short, so it is damaged",
  "bad-zip": "its zip structure doesn't add up, so it is damaged",
  zip64: "it uses zip64, which SpindleLabs packages never do",
  encrypted: "part of it is encrypted",
  "compression-method": "part of it is compressed in a way SpindleLabs packages never use",
  "header-mismatch": "its zip headers disagree with each other, so it is damaged",
  "overlapping-entries": "parts of the zip overlap, so it is damaged or made to trick a reader",
  "too-many-entries": "it holds more than 10,000 files",
  "part-too-large": "one part of it is over 256 MB unpacked",
  "total-too-large": "it unpacks to over 1 GB",
  "zip-bomb": "a part unpacks to over 1000 times its packed size",
  "size-mismatch": "a part's size differs from what the zip says, so it is damaged",
  "bad-deflate": "a part doesn't unpack, so it is damaged",
  "crc-mismatch": "a part's checksum doesn't match, so it is damaged",
  "path-traversal": "a name inside it points outside the package",
  "bad-name": "a name inside it is not allowed",
  "duplicate-entry": "two files inside it have the same name",
  "mimetype-not-first": "it is a zip file, but not a SpindleLabs package",
  "mimetype-compressed": "its package marker is compressed, so it is damaged or not a SpindleLabs package",
  "mimetype-extra-field": "its package marker has extra bytes, so it is damaged or not a SpindleLabs package",
  "mimetype-data-descriptor": "its package marker is written in a way packages never use",
  "mimetype-wrong": "it is a zip file, but not a SpindleLabs package",
  "manifest-not-second": "its list of contents (manifest.json) is missing or out of place",
  "invalid-utf8": "some of its text isn't valid UTF-8, so letters would change",
  bom: "some of its text starts with a byte order mark, which packages never have",
  "bad-json": "some of its text isn't valid JSON, so it is damaged",
  "duplicate-key": "some of its text has the same key twice in one place, so it can't be read one way only",
  "too-deep": "some of its text is nested over 256 levels deep",
  "number-out-of-range": "a number in it is too large to hold",
  "bad-manifest": "its list of contents (manifest.json) is damaged",
  "wrong-format": "it is a package of another kind, not a SpindleLabs project",
  "bad-version": "its format version is not written as a version",
  "unknown-major": "it was made by a newer SpindleLabs. Update SpindleLabs (reload the page) to open it",
  "reader-too-old": "it was made by a newer SpindleLabs. Update SpindleLabs (reload the page) to open it",
  units: "it says it uses units other than millimetres and degrees",
  "bad-document-id": "its document id isn't one SpindleLabs can read",
  "bad-date": "a date in its list of contents isn't written as a date",
  licence: "its licence isn't one SpindleLabs knows",
  "display-name": "its author's display name isn't allowed",
  "required-not-used": "its list of contents names a needed add-on it doesn't use",
  "required-extension": "it needs an add-on this SpindleLabs doesn't have. Update SpindleLabs (reload the page) to open it",
  "extension-not-declared": "it holds an add-on part it doesn't declare",
  "duplicate-part": "two of its parts have the same name",
  "reserved-path": "a part uses a name packages keep for themselves",
  "history-missing": "it holds no design history",
  "duplicate-role": "it holds two parts of a kind it may only have once",
  "bad-media-type": "a part says it is a kind of file it can't be",
  "thumbnail-too-large": "its picture is over 32 KB",
  "bad-sha256": "a checksum in its list of contents isn't written as one",
  "bad-cache-source": "a saved shape in it doesn't say what it was made from",
  "missing-part": "a part its list of contents names is missing, so it is damaged",
  "stray-entry": "it holds a file its list of contents doesn't name",
  "size-mismatch-manifest": "a part's size differs from its list of contents, so it is damaged",
  "sha-mismatch-history": "the design history's checksum doesn't match, so it is damaged",
  "bad-history": "its design history is not a SpindleLabs project",
  "not-plain": "it is not a plain SpindleLabs project",
};

/** What a project file holds, ready for projectFromJson: the history's exact bytes. */
export interface ProjectFileRead {
  kind: "package" | "plain";
  /** The plain project: the whole file when plain, the history part's exact bytes when a package. */
  history: Uint8Array;
  /** What the package holds beside its design that only this tab carries into a save (the browser's kept copy holds the design only), in plain words; empty for a plain file. */
  notKept: string[];
  /** What a save of this design carries from the package it came from; null for a plain file. */
  carry: PackageCarry | null;
  /**
   * The package's mesh cache (.spindle plan PR 5), when it holds one made from this very history that reads cleanly;
   * null otherwise. Never the design: what opens is always rebuilt from the history, and compared with this
   * (open-format meshDifference), the rebuild winning.
   */
  mesh: ReadMeshCache | null;
  /**
   * The package's solid cache (.spindle plan PR 5c, spec section 12) as its exact text, when it holds one made from this
   * very history that reads cleanly; null otherwise. Never the design either: compared with the rebuild's own text.
   */
  brep: { source: CacheSource; text: string } | null;
  /** What the reader dropped and why (a stale or damaged cache, a damaged picture), in its words; empty when nothing was. */
  dropped: string[];
}

/**
 * What a save carries from the package a design came from: its manifest (document id, created time, licence, author,
 * remix sources, unknown fields, all as read) and every part but the history and the caches, by path. The caches are
 * left behind: the design is always rebuilt from its history, and PR 5 writes them afresh.
 */
export interface PackageCarry {
  manifest: Manifest;
  parts: ReadonlyMap<string, Uint8Array>;
}

/** The package's own things beside the design (the manifest's licence, author and remix sources, its picture, view, add-ons). Caches are not listed: they are rebuilt from the history anyway. */
function notKeptBySave(read: ReadResult): string[] {
  const doc = read.manifest.document;
  const out: string[] = [];
  if (doc.licence !== "none") out.push(`its licence (${doc.licence})`);
  if (doc.author !== undefined) out.push("its author");
  if (doc.derivedFrom !== undefined && doc.derivedFrom.length > 0) out.push("where it was remixed from");
  const roles = new Set(read.manifest.parts.map((p) => p.role));
  if (roles.has("thumbnail")) out.push("its picture (until the design changes)");
  if (roles.has("view")) out.push("its saved view");
  // An add-on part must be declared in extensionsUsed (the reader refuses one that isn't), so this covers every one.
  if (read.manifest.extensionsUsed.length > 0) out.push("its add-on parts");
  return out;
}

/**
 * Reads a project file's bytes, either flavour: a plain file is handed back untouched (projectFromJson refuses it in its
 * own words, as before); a package is read by the reference reader and refused, as a PackageRefused naming its code,
 * when it breaks any rule. Never half-reads: a package either gives its whole history or throws.
 */
export async function readProjectFile(bytes: Uint8Array): Promise<ProjectFileRead> {
  if (identify(bytes) === "plain") return { kind: "plain", history: bytes, notKept: [], carry: null, mesh: null, brep: null, dropped: [] };
  let read: ReadResult;
  try {
    read = await readPackage(bytes);
  } catch (e) {
    if (e instanceof FormatError) throw new PackageRefused(e.code, REFUSAL_WORDS[e.code]);
    throw e;
  }
  const part = read.manifest.parts.find((p) => p.role === "history")!; // readPackage refuses a package without one
  const parts = new Map<string, Uint8Array>();
  for (const p of read.manifest.parts) if (p.role !== "history" && !CACHE_PARTS.includes(p.role)) parts.set(p.path, read.parts.get(p.path)!);
  const manifest = { ...read.manifest, parts: read.manifest.parts.filter((p) => p.role === "history" || parts.has(p.path)) };
  return { kind: "package", history: read.parts.get(part.path)!, notKept: notKeptBySave(read), carry: { manifest, parts }, mesh: meshOf(read), brep: brepOf(read), dropped: read.warnings.map((w) => w.message) };
}

/** The mesh cache readPackage kept (fresh, and checked), read; null when it kept none. */
function meshOf(read: ReadResult): ReadMeshCache | null {
  const mesh = read.manifest.parts.find((p) => p.role === "mesh");
  const data = read.manifest.parts.find((p) => p.role === "mesh-data");
  if (mesh === undefined || data === undefined) return null;
  // readPackage parsed and checked it already (it would have dropped it otherwise), so this neither throws nor differs.
  const json: unknown = JSON.parse(new TextDecoder().decode(read.parts.get(mesh.path)!));
  return decodeMeshCache(json, read.parts.get(data.path)!, data.path);
}

/** The solid cache readPackage kept (fresh, and checked), as its exact text; null when it kept none. */
function brepOf(read: ReadResult): { source: CacheSource; text: string } | null {
  const part = read.manifest.parts.find((p) => p.role === "brep");
  if (part === undefined) return null;
  // readPackage read it as strict UTF-8 JSON already, so this decodes it exactly.
  return { source: { ...part.source! }, text: new TextDecoder().decode(read.parts.get(part.path)!) };
}

/** The cache roles (spec 7): left behind by a save, as the design is rebuilt from its history. */
const CACHE_PARTS: readonly string[] = ["brep", "mesh", "mesh-data"];

const OURS = `${READER_VERSION.major}.${READER_VERSION.minor}`;
/** The later of two "MAJOR.MINOR" versions (already checked to be that form), by number: "0.12" is later than "0.9". */
export function laterVersion(a: string, b: string): string {
  const [am, an] = a.split(".").map(Number);
  const [bm, bn] = b.split(".").map(Number);
  return am > bm || (am === bm && an > bn) ? a : b;
}

/** How a project file is written. */
export interface WriteOptions {
  /** Now, RFC 3339 UTC (nowRfc3339): a new design's created time, and modified when the design changed. */
  now: string;
  /** The app that writes: its name and version. */
  generator: { name: string; version: string };
  /** A fresh document id, for a design that came from no package (spec 6.2: kept across every later save of it). */
  newId: () => string;
  /**
   * The bodies as drawn from this very text's design, and the kernel version that built them (.spindle plan PR 5):
   * written as the mesh cache, stamped with the history's SHA-256. Leave out (or null) when what is drawn is not this
   * text's design (a rebuild under way): a cache is only ever written for the history it shows.
   */
  mesh?: { kernel: string; bodies: readonly MeshBody[] } | null;
  /**
   * The same bodies' solid cache (.spindle plan PR 5c): `write` is asked for the text under the history's source (the
   * kernel's `body_brep_cache`), once the history's SHA-256 is known. Its refusal, or a text a reader would drop, leaves
   * the file without a solid cache (`brepLeftOut` says why); it never stops the save. Leave out (or null) exactly when
   * `mesh` is.
   */
  brep?: { kernel: string; write: (source: CacheSource) => Promise<{ text: string } | { refused: string; message: string }> } | null;
}

/** The solid cache's part's path (spec section 12). */
export const BREP_PATH = "brep.json";

/** The most bytes of solid cache a save writes: what the kernel reads back (brep_cache::MAX_BYTES, 64 MiB). */
export const MAX_BREP_BYTES = 64 << 20;

/**
 * The solid cache's bytes for this history, or why the file goes without one: the kernel's refusal, an error on the
 * way (a body freed by a rebuild started since), or a text that breaks a reader's rules (checked here as readPackage
 * checks it, so a save never writes a cache a reader drops).
 */
async function brepBytes(brep: NonNullable<WriteOptions["brep"]>, source: CacheSource): Promise<{ bytes: Uint8Array } | { leftOut: string }> {
  let answer: { text: string } | { refused: string; message: string };
  try {
    answer = await brep.write(source);
  } catch (e) {
    return { leftOut: `the kernel couldn't write it: ${e instanceof Error ? e.message : String(e)}` };
  }
  if ("refused" in answer) return { leftOut: `the kernel refused it (${answer.refused}): ${answer.message}` };
  const bytes = new TextEncoder().encode(answer.text);
  if (bytes.length > MAX_BREP_BYTES) return { leftOut: `it is ${bytes.length} bytes, over the ${MAX_BREP_BYTES} a reader takes` };
  let json: unknown;
  try {
    json = parseStrictJsonBytes(bytes, BREP_PATH);
  } catch (e) {
    if (!(e instanceof FormatError)) throw e;
    return { leftOut: e.message };
  }
  const problem = sourceProblem(json, source)?.message ?? brepProblem(json);
  return problem === null ? { bytes } : { leftOut: problem };
}

/** The mesh cache's parts' paths (spec section 9). */
export const MESH_PATH = "mesh.json";

/** The history part's path when a design came from no package. */
export const HISTORY_PATH = "project.json";

/**
 * Writes `text` (projectToJson's plain project) as a .spindle package (spec section 3): the stored "mimetype" first,
 * so a file's first bytes tell the kinds apart, then manifest.json, then the history part straight after it, its bytes
 * exactly `text`'s UTF-8 (so the package and Save as plain JSON hold the very same design bytes), then whatever else
 * `carry` brings, in its order. With `carry`, its document id, created time, licence, author, remix sources and unknown
 * fields stay; title follows the project's name; revision and modified change only when the history did; the picture
 * goes once the history changes (it would show a design that is no longer there). Returns the bytes and the carry for
 * the next save of this design. The same text, carry and options give the same bytes from the same compressor.
 */
export async function writeProjectFile(text: string, carry: PackageCarry | null, options: WriteOptions): Promise<{ bytes: Uint8Array; carry: PackageCarry; meshLeftOut?: string; brepLeftOut?: string }> {
  const history = new TextEncoder().encode(text);
  const sha = await sha256Hex(history);
  const parsedName = (JSON.parse(text) as { name?: unknown }).name;
  const title = [...(typeof parsedName === "string" && parsedName !== "" ? parsedName : "Untitled")].slice(0, MAX_TITLE).join("");
  const before = carry?.manifest.parts.find((p) => p.role === "history");
  const changed = before === undefined || before.sha256 !== sha;
  const revision = `sha256:${sha.slice(0, 16)}`;
  const document: Manifest["document"] =
    carry === null
      ? { id: options.newId(), revision, title, created: options.now, modified: options.now, licence: "none" }
      : { ...carry.manifest.document, title, ...(changed ? { revision, modified: options.now } : {}) };
  const historyPath = before?.path ?? HISTORY_PATH;
  const parts = new Map<string, Uint8Array>([[historyPath, history]]);
  // carry.parts holds every part but the history and the caches, so a part listed there is one to keep.
  const kept = (carry?.manifest.parts ?? []).filter((p) => carry!.parts.has(p.path) && !(changed && p.role === "thumbnail"));
  for (const p of kept) parts.set(p.path, carry!.parts.get(p.path)!);
  // The caches come straight after the history, made afresh from what is drawn (never carried: readProjectFile leaves
  // them behind). A carried part already under a cache's path (an older writer's) keeps it, and no cache is written.
  const caches: PartEntry[] = [];
  let meshLeftOut: string | undefined;
  let brepLeftOut: string | undefined;
  if (options.brep && parts.has(BREP_PATH)) {
    brepLeftOut = `the file already holds a part named ${BREP_PATH}`;
  } else if (options.brep) {
    const source = { historySha256: sha, kernel: options.brep.kernel };
    const made = await brepBytes(options.brep, source);
    if ("leftOut" in made) brepLeftOut = made.leftOut;
    else {
      parts.set(BREP_PATH, made.bytes);
      caches.push({ path: BREP_PATH, role: "brep", mediaType: "application/json", size: made.bytes.length, sha256: "", source });
    }
  }
  if (options.mesh && (parts.has(MESH_PATH) || parts.has(MESH_DATA_PATH))) {
    meshLeftOut = `the file already holds a part named ${MESH_PATH} or ${MESH_DATA_PATH}`;
  } else if (options.mesh) {
    const source = { historySha256: sha, kernel: options.mesh.kernel };
    try {
      const { json, bin } = encodeMeshCache({ source, bodies: options.mesh.bodies });
      parts.set(MESH_PATH, json);
      parts.set(MESH_DATA_PATH, bin);
      caches.push(
        { path: MESH_PATH, role: "mesh", mediaType: "application/json", size: json.length, sha256: "", source },
        { path: MESH_DATA_PATH, role: "mesh-data", mediaType: "application/octet-stream", size: bin.length, sha256: "" },
      );
    } catch (e) {
      // A mesh a reader would drop (a point past 1 km, an index out of range) is no cache: the file saves without one.
      if (!(e instanceof MeshCacheError)) throw e;
      meshLeftOut = e.message;
    }
  }
  const manifest: Manifest = {
    ...(carry?.manifest ?? {
      format: FORMAT_NAME,
      units: { ...UNITS },
      extensionsUsed: [],
      extensionsRequired: [],
    }),
    // A newer minor version read keeps its number: its fields are carried as read, so the file claims no less than it holds.
    version: laterVersion(carry?.manifest.version ?? OURS, OURS),
    minReaderVersion: laterVersion(carry?.manifest.minReaderVersion ?? OURS, OURS),
    generator: { ...options.generator },
    document,
    parts: [
      { ...(before ?? {}), path: historyPath, role: "history", mediaType: before?.mediaType ?? PLAIN_MEDIA_TYPE, size: history.length, sha256: sha },
      ...caches,
      ...kept.map((p) => ({ ...p })),
    ],
  } as Manifest;
  const bytes = await writePackage({ manifest, parts });
  // The next save carries what this one kept, never the caches: it writes its own from what is drawn then.
  const keptParts = new Map(parts);
  for (const path of [historyPath, ...caches.map((p) => p.path)]) keptParts.delete(path);
  const next = { ...manifest, parts: manifest.parts.filter((p) => !caches.includes(p)) };
  return { bytes, carry: { manifest: next, parts: keptParts }, ...(meshLeftOut !== undefined && { meshLeftOut }), ...(brepLeftOut !== undefined && { brepLeftOut }) };
}

/** "A", "A and B", "A, B and C" (never given an empty list). */
const andList = (items: readonly string[]) => (items.length === 1 ? items[0] : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** What Open says about an opened package's things beside the design, or "" when it has none: Save keeps them, the browser's own copy doesn't. */
export function notKeptWords(notKept: readonly string[]): string {
  if (notKept.length === 0) return "";
  const them = notKept.length === 1 ? "it" : "them";
  return `This package also holds ${andList(notKept)}. Save keeps ${them} in the file, but the copy this browser keeps holds the design only, so save before you reload or close this tab, or a later save leaves ${them} out.`;
}
