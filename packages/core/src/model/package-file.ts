// Opening .spindle packages (.spindle plan PR 3, docs/open-format/spec.md): a project file is either plain JSON (what
// SpindleLabs saves today) or a zip package, told apart by its first bytes. A package is read by the open format's
// reference reader (@fission/open-format readPackage), which refuses anything breaking a rule with one error code; its
// history part's exact bytes are then opened as a plain file is (projectFromJson). Caches (brep, mesh) and every other
// optional part are ignored: the design is always rebuilt from its history, so a cache can never change what opens.
// Saving stays plain JSON in this step, so what a save leaves out of an opened package is said when it opens.

import { FormatError, identify, readPackage, type FormatErrorCode, type ReadResult } from "@fission/open-format";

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
  /** What the package holds that saving (plain JSON for now) won't keep, in plain words; empty for a plain file. */
  notKept: string[];
}

/** The package's own things a plain save leaves out (the manifest's licence, author and remix sources, its picture, view, add-ons). Caches are not listed: they are rebuilt from the history anyway. */
function notKeptBySave(read: ReadResult): string[] {
  const doc = read.manifest.document;
  const out: string[] = [];
  if (doc.licence !== "none") out.push(`its licence (${doc.licence})`);
  if (doc.author !== undefined) out.push("its author");
  if (doc.derivedFrom !== undefined && doc.derivedFrom.length > 0) out.push("where it was remixed from");
  const roles = new Set(read.manifest.parts.map((p) => p.role));
  if (roles.has("thumbnail")) out.push("its picture");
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
  if (identify(bytes) === "plain") return { kind: "plain", history: bytes, notKept: [] };
  let read: ReadResult;
  try {
    read = await readPackage(bytes);
  } catch (e) {
    if (e instanceof FormatError) throw new PackageRefused(e.code, REFUSAL_WORDS[e.code]);
    throw e;
  }
  const part = read.manifest.parts.find((p) => p.role === "history")!; // readPackage refuses a package without one
  return { kind: "package", history: read.parts.get(part.path)!, notKept: notKeptBySave(read) };
}

/** "A", "A and B", "A, B and C" (never given an empty list). */
const andList = (items: readonly string[]) => (items.length === 1 ? items[0] : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** What Open says about an opened package's things a save won't keep, or "" when a save keeps everything that matters. */
export function notKeptWords(notKept: readonly string[]): string {
  if (notKept.length === 0) return "";
  return `This package also holds ${andList(notKept)}. SpindleLabs saves the design itself for now, so a save won't keep ${notKept.length === 1 ? "it" : "them"}.`;
}
