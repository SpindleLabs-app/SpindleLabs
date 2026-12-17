// Opening .spindle packages (.spindle plan PR 3): readProjectFile hands a plain file on untouched, gives a package's
// history part's exact bytes, refuses a broken package naming its code, and lists in words what a plain save won't keep.
// The Python judge, the fuzzer and real damaged files are in packages/testing/test/package-open.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ERROR_CODES, PACKAGE_MEDIA_TYPE, plainToPackage, writePackage, type Manifest } from "@fission/open-format";
import { notKeptWords, PackageRefused, readProjectFile, REFUSAL_WORDS } from "../src/model/package-file.ts";
import { emptyProject, projectToJson } from "../src/model/project.ts";

const enc = (s: string) => new TextEncoder().encode(s);
const HISTORY = enc(projectToJson({ ...emptyProject("Bracket") }));
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);

/** A good package: the history listed after a view part (so "first part" and "the history" differ), with `change` applied to its manifest. */
async function pkg(change: (m: Manifest, parts: Map<string, Uint8Array>) => void = () => {}): Promise<Uint8Array> {
  const manifest: Manifest = {
    format: "spindlelabs-project", version: "0.1", minReaderVersion: "0.1",
    generator: { name: "test", version: "1" },
    units: { length: "mm", angle: "deg", axes: "right-handed, Z up" },
    document: { id: "doc-1", revision: "r1", title: "Bracket", created: "2026-12-16T00:00:00Z", modified: "2026-12-16T00:00:00Z", licence: "none" },
    extensionsUsed: [], extensionsRequired: [],
    parts: [
      { path: "a-view.json", role: "view", mediaType: "application/json", size: 0, sha256: "" },
      { path: "z-history.json", role: "history", mediaType: "application/vnd.spindlelabs.project+json", size: 0, sha256: "" },
    ],
  };
  const parts = new Map([["a-view.json", enc('{"version":1}')], ["z-history.json", HISTORY]]);
  change(manifest, parts);
  return writePackage({ manifest, parts });
}
const drop = (m: Manifest, parts: Map<string, Uint8Array>, path: string) => {
  m.parts = m.parts.filter((p) => p.path !== path);
  parts.delete(path);
};

test("a plain file is handed on as the very same bytes, nothing listed", async () => {
  for (const plain of [HISTORY, enc("not json at all"), new Uint8Array(0), enc("PK\x03")]) {
    const read = await readProjectFile(plain);
    assert.equal(read.kind, "plain");
    assert.equal(read.history, plain);
    assert.deepEqual(read.notKept, []);
  }
});

test("a package gives its history part's exact bytes, found by role, not by place", async () => {
  const read = await readProjectFile(await pkg());
  assert.equal(read.kind, "package");
  assert.deepEqual([...read.history], [...HISTORY]);
  // plainToPackage's history is the plain file, byte for byte.
  assert.deepEqual([...(await readProjectFile(await plainToPackage(HISTORY))).history], [...HISTORY]);
});

test("each thing a plain save won't keep is listed, one at a time, in order", async () => {
  const without = (m: Manifest, parts: Map<string, Uint8Array>) => drop(m, parts, "a-view.json");
  assert.deepEqual((await readProjectFile(await pkg(without))).notKept, []);
  assert.deepEqual((await readProjectFile(await pkg())).notKept, ["its saved view"]);
  const cases: [string, (m: Manifest, parts: Map<string, Uint8Array>) => void][] = [
    ["its licence (CC-BY-SA-4.0)", (m) => (m.document.licence = "CC-BY-SA-4.0")],
    ["its author", (m) => (m.document.author = { displayName: "Ben P" })],
    ["where it was remixed from", (m) => (m.document.derivedFrom = [{ where: "file", documentId: "d", revision: "r", title: "T", licence: "CC0-1.0" }])],
    ["its picture", (m, parts) => {
      m.parts.push({ path: "thumbnail.png", role: "thumbnail", mediaType: "image/png", size: 0, sha256: "" });
      parts.set("thumbnail.png", PNG);
    }],
    ["its add-on parts", (m, parts) => {
      m.extensionsUsed = ["com.example.notes"];
      m.parts.push({ path: "ext/notes.json", role: "extension", mediaType: "application/json", size: 0, sha256: "", extension: "com.example.notes" });
      parts.set("ext/notes.json", enc("{}"));
    }],
    ["its add-on parts", (m) => (m.extensionsUsed = ["com.example.notes"])], // declared, no part of its own
  ];
  for (const [words, change] of cases) {
    const read = await readProjectFile(await pkg((m, parts) => (without(m, parts), change(m, parts))));
    assert.deepEqual(read.notKept, [words], words);
  }
  // An empty remix list is nothing to keep; all of them at once come in a fixed order.
  assert.deepEqual((await readProjectFile(await pkg((m, p) => (without(m, p), (m.document.derivedFrom = []))))).notKept, []);
  const all = await pkg((m, parts) => {
    for (const [, change] of cases) change(m, parts);
  });
  assert.deepEqual((await readProjectFile(all)).notKept, ["its licence (CC-BY-SA-4.0)", "its author", "where it was remixed from", "its picture", "its saved view", "its add-on parts"]);
});

test("the words, worked out by hand", () => {
  assert.equal(notKeptWords([]), "");
  assert.equal(notKeptWords(["its author"]), "This package also holds its author. SpindleLabs saves the design itself for now, so a save won't keep it.");
  assert.equal(notKeptWords(["its author", "its picture"]), "This package also holds its author and its picture. SpindleLabs saves the design itself for now, so a save won't keep them.");
  assert.equal(notKeptWords(["a", "b", "c"]), "This package also holds a, b and c. SpindleLabs saves the design itself for now, so a save won't keep them.");
});

test("a broken package is refused as a PackageRefused naming its code, with that code's words", async () => {
  assert.deepEqual(Object.keys(REFUSAL_WORDS).sort(), [...ERROR_CODES].sort());
  // Each code says something of its own words: a lower-case clause that follows "can't open this package: ".
  for (const [code, words] of Object.entries(REFUSAL_WORDS)) assert.match(words, /^[a-z].{14,}[A-Za-z)]$/, code);
  // A newer SpindleLabs's file says to update, and nothing else does.
  const update = Object.entries(REFUSAL_WORDS).filter(([, w]) => w.includes("Update SpindleLabs")).map(([c]) => c).sort();
  assert.deepEqual(update, ["reader-too-old", "required-extension", "unknown-major"]);
  const good = await pkg();
  const cut = good.subarray(0, good.length - 1);
  const refusal = await readProjectFile(cut).then(() => null, (e: unknown) => e);
  assert.ok(refusal instanceof PackageRefused);
  assert.ok(refusal instanceof Error);
  assert.equal(refusal.name, "PackageRefused");
  assert.equal(refusal.code, "bad-zip");
  assert.equal(refusal.message, `can't open this package: ${REFUSAL_WORDS["bad-zip"]} (error code bad-zip)`);
  // The first 38 bytes of a package and then something else: a zip, but its marker is wrong.
  const wrongMarker = good.slice();
  wrongMarker.set(enc("application/vnd.spindlelabs.project+zap"), 38);
  assert.equal(PACKAGE_MEDIA_TYPE.length, 39);
  await assert.rejects(() => readProjectFile(wrongMarker), (e: unknown) => e instanceof PackageRefused && /error code (crc-mismatch|mimetype-wrong)\)$/.test(e.message));
});

test("anything but a rule's refusal is not dressed up as one: it reaches the caller as it is", async () => {
  // The browser refuses to hash bytes in shared memory (a TypeError from crypto.subtle): a fault, not a broken file.
  const good = await pkg();
  const shared = new Uint8Array(new SharedArrayBuffer(good.length));
  shared.set(good);
  await assert.rejects(() => readProjectFile(shared), (e: unknown) => e instanceof TypeError && !(e instanceof PackageRefused));
});
