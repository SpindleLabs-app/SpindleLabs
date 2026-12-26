// Opening .spindle packages (.spindle plan PR 3): readProjectFile hands a plain file on untouched, gives a package's
// history part's exact bytes, refuses a broken package naming its code, and lists in words what it holds beside the
// design. Saving (.spindle plan PR 4): writeProjectFile's package, worked out by hand, and what it carries from an opened one.
// The Python judge, the fuzzer and real damaged files are in packages/testing/test/package-open.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ERROR_CODES, PACKAGE_MEDIA_TYPE, plainToPackage, writePackage, type Manifest } from "@fission/open-format";
import { readZipDirectory } from "@fission/open-format";
import { HISTORY_PATH, laterVersion, leaveOutUnknown, notKeptWords, PackageRefused, readProjectFile, REFUSAL_WORDS, unknownQuestion, writeProjectFile, type PackageCarry, type WriteOptions } from "../src/model/package-file.ts";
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
    assert.equal(read.carry, null);
    assert.equal(read.mesh, null);
    assert.deepEqual(read.dropped, []);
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
    ["its picture (until the design changes)", (m, parts) => {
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
  assert.deepEqual((await readProjectFile(all)).notKept, ["its licence (CC-BY-SA-4.0)", "its author", "where it was remixed from", "its picture (until the design changes)", "its saved view", "its add-on parts"]);
});

test("the words, worked out by hand", () => {
  assert.equal(notKeptWords([]), "");
  assert.equal(notKeptWords(["its author"]), "This package also holds its author. Save keeps it in the file, but the copy this browser keeps holds the design only, so save before you reload or close this tab, or a later save leaves it out.");
  assert.equal(notKeptWords(["its author", "its picture"]), "This package also holds its author and its picture. Save keeps them in the file, but the copy this browser keeps holds the design only, so save before you reload or close this tab, or a later save leaves them out.");
  assert.equal(notKeptWords(["a", "b", "c"]), "This package also holds a, b and c. Save keeps them in the file, but the copy this browser keeps holds the design only, so save before you reload or close this tab, or a later save leaves them out.");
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

// ---- Saving (.spindle plan PR 4) ----

const NOW = "2026-12-17T01:02:03Z";
const LATER = "2026-12-18T04:05:06Z";
const OPTIONS: WriteOptions = { now: NOW, generator: { name: "SpindleLabs", version: "9.8.7" }, newId: () => "fresh-id" };
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const sha = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b as Uint8Array<ArrayBuffer>))].map((x) => x.toString(16).padStart(2, "0")).join("");
/** The zip's entry names in the order they are stored. */
const namesOf = (bytes: Uint8Array) => readZipDirectory(bytes).map((e) => e.name);
/** The saved package's manifest, read back. */
const manifestOf = async (bytes: Uint8Array) => (await readPackageStrict(bytes)).manifest;
async function readPackageStrict(bytes: Uint8Array) {
  const { readPackage } = await import("@fission/open-format");
  return readPackage(bytes);
}

test("hand-worked: a design from no package saves as mimetype, manifest, then its history, the history its text byte for byte", async () => {
  const text = projectToJson(emptyProject("Bracket"));
  const { bytes, carry } = await writeProjectFile(text, null, OPTIONS);
  // The first bytes say "package": the stored mimetype entry, the same 77 bytes Open routes by.
  assert.deepEqual([...bytes.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  assert.equal(dec(bytes.subarray(30, 38)), "mimetype");
  assert.equal(dec(bytes.subarray(38, 77)), PACKAGE_MEDIA_TYPE);
  assert.deepEqual(namesOf(bytes), ["mimetype", "manifest.json", HISTORY_PATH]);
  assert.equal(HISTORY_PATH, "project.json");
  const read = await readProjectFile(bytes);
  assert.equal(read.kind, "package");
  assert.equal(dec(read.history), text);
  const h = await sha(enc(text));
  assert.deepEqual(await manifestOf(bytes), {
    format: "spindlelabs-project", version: "0.1", minReaderVersion: "0.1",
    generator: { name: "SpindleLabs", version: "9.8.7" },
    units: { length: "mm", angle: "deg", axes: "right-handed, Z up" },
    document: { id: "fresh-id", revision: `sha256:${h.slice(0, 16)}`, title: "Bracket", created: NOW, modified: NOW, licence: "none" },
    extensionsUsed: [], extensionsRequired: [],
    parts: [{ path: "project.json", role: "history", mediaType: "application/vnd.spindlelabs.project+json", size: enc(text).length, sha256: h }],
  });
  // The carry for the next save is that manifest, with no parts beside the history.
  assert.deepEqual(carry.manifest, await manifestOf(bytes));
  assert.equal(carry.parts.size, 0);
});

test("the title follows the project's name: Untitled when it has none, cut at 200 whole characters", async () => {
  const titleOf = async (name: string) => (await manifestOf((await writeProjectFile(projectToJson(emptyProject(name)), null, OPTIONS)).bytes)).document.title;
  assert.equal(await titleOf(""), "Untitled");
  assert.equal(await titleOf("A"), "A");
  const long = "😀".repeat(201);
  assert.equal(await titleOf(long), "😀".repeat(200));
  assert.equal(await titleOf("x".repeat(200)), "x".repeat(200));
});

test("saving again keeps the document id and created time; revision and modified change only when the design did", async () => {
  const text = projectToJson(emptyProject("Bracket"));
  let ids = 0;
  const first = await writeProjectFile(text, null, { ...OPTIONS, newId: () => `id-${++ids}` });
  const same = await writeProjectFile(text, first.carry, { ...OPTIONS, now: LATER, newId: () => `id-${++ids}` });
  assert.equal(ids, 1, "a design already in a package gets no new id");
  const a = await manifestOf(first.bytes);
  const b = await manifestOf(same.bytes);
  assert.deepEqual(b.document, a.document);
  assert.deepEqual([...same.bytes], [...first.bytes], "an unchanged design saves to the same bytes");
  const changedText = projectToJson(emptyProject("Bracket 2"));
  const changed = await manifestOf((await writeProjectFile(changedText, same.carry, { ...OPTIONS, now: LATER })).bytes);
  assert.equal(changed.document.id, "id-1");
  assert.equal(changed.document.created, NOW);
  assert.equal(changed.document.modified, LATER);
  assert.equal(changed.document.revision, `sha256:${(await sha(enc(changedText))).slice(0, 16)}`);
  assert.notEqual(changed.document.revision, a.document.revision);
  assert.equal(changed.document.title, "Bracket 2");
});

/** An opened package with everything a save must carry: licence, author, remix sources, unknown fields, view, picture, add-on, and caches. */
async function richPackage(): Promise<Uint8Array> {
  return pkg((m, parts) => {
    m.version = "0.7"; // a newer minor version, read by this one
    m.document.licence = "CC-BY-SA-4.0";
    m.document.author = { displayName: "Ben P", futureAuthorField: 1 };
    m.document.derivedFrom = [{ where: "file", documentId: "d", revision: "r", title: "T", licence: "CC0-1.0" }];
    m.document.futureDocField = { keep: [1, -0, "x"] };
    m.futureTopField = "kept";
    m.extensionsUsed = ["com.example.notes"];
    m.parts[1].futurePartField = true; // on the history part
    m.parts.push({ path: "thumbnail.png", role: "thumbnail", mediaType: "image/png", size: 0, sha256: "" });
    parts.set("thumbnail.png", PNG);
    m.parts.push({ path: "ext/notes.json", role: "extension", mediaType: "application/json", size: 0, sha256: "", extension: "com.example.notes" });
    parts.set("ext/notes.json", enc('{"note":"hi"}'));
  });
}

test("an opened package's own things are carried into its save: unchanged design, everything but caches kept as read", async () => {
  const opened = await readProjectFile(await richPackage());
  assert.ok(opened.carry);
  assert.deepEqual([...opened.carry.parts.keys()].sort(), ["a-view.json", "ext/notes.json", "thumbnail.png"]);
  const { bytes } = await writeProjectFile(dec(opened.history), opened.carry, { ...OPTIONS, now: LATER });
  const before = opened.carry.manifest;
  const after = await manifestOf(bytes);
  // The history first after the manifest, under its own path, then the rest in the order read.
  assert.deepEqual(namesOf(bytes), ["mimetype", "manifest.json", "z-history.json", "a-view.json", "thumbnail.png", "ext/notes.json"]);
  assert.deepEqual(after.parts.map((p) => p.path), ["z-history.json", "a-view.json", "thumbnail.png", "ext/notes.json"]);
  assert.equal(after.parts[0].futurePartField, true);
  assert.deepEqual(after.document, { ...before.document, title: "Bracket" });
  assert.equal(after.document.revision, "r1"); // unchanged design, unchanged revision
  assert.equal(after.document.modified, "2026-12-16T00:00:00Z");
  assert.equal(after.futureTopField, "kept");
  assert.deepEqual(after.document.futureDocField, { keep: [1, -0, "x"] });
  assert.ok(Object.is((after.document.futureDocField as { keep: number[] }).keep[1], -0));
  assert.equal(after.version, "0.7");
  assert.equal(after.minReaderVersion, "0.1");
  assert.deepEqual(after.generator, { name: "SpindleLabs", version: "9.8.7" });
  assert.deepEqual(after.extensionsUsed, ["com.example.notes"]);
  const again = await readPackageStrict(bytes);
  for (const path of ["a-view.json", "thumbnail.png", "ext/notes.json"]) assert.deepEqual([...again.parts.get(path)!], [...opened.carry.parts.get(path)!], path);
});

test("a changed design drops the picture (it shows a design no longer there) and keeps the rest", async () => {
  const opened = await readProjectFile(await richPackage());
  const changed = projectToJson(emptyProject("Bracket v2"));
  const { bytes, carry } = await writeProjectFile(changed, opened.carry, { ...OPTIONS, now: LATER });
  assert.deepEqual(namesOf(bytes), ["mimetype", "manifest.json", "z-history.json", "a-view.json", "ext/notes.json"]);
  const after = await manifestOf(bytes);
  assert.equal(after.document.id, "doc-1");
  assert.equal(after.document.licence, "CC-BY-SA-4.0");
  assert.equal(after.document.modified, LATER);
  assert.equal(after.document.created, "2026-12-16T00:00:00Z");
  assert.deepEqual([...carry.parts.keys()], ["a-view.json", "ext/notes.json"]);
});

test("caches are left behind: a brep, a mesh and its data never reach the carry or the save", async () => {
  const h = await sha(HISTORY);
  // A fresh, well-formed brep cache (one square face), so the reader keeps it and only the save leaves it behind.
  const brep = {
    version: 1,
    source: { historySha256: h, kernel: "0.70.0" },
    bodies: [{
      id: "body:feature-1", number: 1,
      faces: [{ name: "face:feature-1/bottom", surface: { type: "plane", origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, -1] }, loops: [[0, 1, 2, 3]] }],
      edges: ["a", "b", "c", "d"].map((n, i) => ({ name: `edge:feature-1/${n}`, curve: { type: "line" }, start: i, end: (i + 1) % 4 })),
      vertices: [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]],
    }],
  };
  // And a fresh mesh cache: one triangle, positions at 0, indices at 36, its face at 48 (52 bytes of mesh data).
  const bin = new Uint8Array(52);
  const v = new DataView(bin.buffer);
  [0, 0, 0, 10, 0, 0, 0, 10, 0].forEach((x, k) => v.setFloat32(4 * k, x, true));
  [0, 1, 2].forEach((x, k) => v.setUint32(36 + 4 * k, x, true));
  const mesh = {
    version: 1, source: { historySha256: h, kernel: "0.70.0" }, data: "cache/mesh.bin",
    bodies: [{ id: "body:feature-1", number: 1, faces: ["face:feature-1/bottom"], min: [0, 0, 0], max: [10, 10, 0], positions: { offset: 0, count: 3 }, indices: { offset: 36, count: 3 }, triangleFaces: { offset: 48, count: 1 } }],
  };
  const withCache = await pkg((m, parts) => {
    m.parts.push({ path: "cache/brep.json", role: "brep", mediaType: "application/json", size: 0, sha256: "", source: { historySha256: h, kernel: "0.70.0" } });
    parts.set("cache/brep.json", enc(JSON.stringify(brep)));
    m.parts.push({ path: "cache/mesh.json", role: "mesh", mediaType: "application/json", size: 0, sha256: "", source: { historySha256: h, kernel: "0.70.0" } });
    parts.set("cache/mesh.json", enc(JSON.stringify(mesh)));
    m.parts.push({ path: "cache/mesh.bin", role: "mesh-data", mediaType: "application/octet-stream", size: 0, sha256: "" });
    parts.set("cache/mesh.bin", bin);
  });
  const { readPackage } = await import("@fission/open-format");
  const raw = await readPackage(withCache);
  assert.deepEqual(raw.warnings, [], "the reader keeps the cache: it is fresh and well formed");
  for (const path of ["cache/brep.json", "cache/mesh.json", "cache/mesh.bin"]) assert.ok(raw.parts.has(path), path);
  const opened = await readProjectFile(withCache);
  // PR 5: the mesh cache is read (by its role, wherever its data part is) to be compared with the rebuild, not carried.
  assert.deepEqual([...opened.mesh!.bodies[0].positions], [0, 0, 0, 10, 0, 0, 0, 10, 0]);
  assert.deepEqual([...opened.carry!.parts.keys()], ["a-view.json"]);
  assert.deepEqual(opened.carry!.manifest.parts.map((p) => p.role), ["view", "history"]);
  const { bytes } = await writeProjectFile(dec(opened.history), opened.carry, OPTIONS);
  assert.deepEqual(namesOf(bytes), ["mimetype", "manifest.json", "z-history.json", "a-view.json"]);
});

test("an older manifest's versions are raised to this writer's; a newer minReaderVersion is kept", async () => {
  const carryWith = async (version: string, minReader: string): Promise<PackageCarry> => {
    const opened = await readProjectFile(await pkg((m) => ((m.version = version), (m.minReaderVersion = minReader))));
    return opened.carry!;
  };
  const write = async (c: PackageCarry) => manifestOf((await writeProjectFile(dec(HISTORY), c, OPTIONS)).bytes);
  const newer = await write(await carryWith("0.12", "0.1"));
  assert.equal(newer.version, "0.12", "0.12 is later than 0.1, though it sorts before it as text");
  const same = await write(await carryWith("0.1", "0.1"));
  assert.equal(same.version, "0.1");
  assert.equal(same.minReaderVersion, "0.1");
  // A carried manifest at 0.0 (older than this writer) says 0.1.
  const c = await carryWith("0.1", "0.1");
  const older = await write({ ...c, manifest: { ...c.manifest, version: "0.0", minReaderVersion: "0.0" } });
  assert.equal(older.version, "0.1");
  assert.equal(older.minReaderVersion, "0.1");
});

test("plain to package and back is byte-identical, and package to plain to package too", async () => {
  for (const name of ["", "Bracket", "π ≈ 3.14159 😀"]) {
    const text = projectToJson(emptyProject(name));
    const first = await writeProjectFile(text, null, OPTIONS);
    const back = await readProjectFile(first.bytes);
    assert.equal(dec(back.history), text);
    const second = await writeProjectFile(dec(back.history), back.carry, { ...OPTIONS, now: LATER });
    assert.deepEqual([...second.bytes], [...first.bytes]);
  }
});

test("a history that isn't a project is never written: the save fails, no package made", async () => {
  await assert.rejects(() => writeProjectFile("{\"name\":\"x\"}", null, OPTIONS));
  await assert.rejects(() => writeProjectFile("not json", null, OPTIONS));
});

test("laterVersion compares MAJOR.MINOR by number, major first", () => {
  assert.equal(laterVersion("0.12", "0.9"), "0.12");
  assert.equal(laterVersion("0.9", "0.12"), "0.12");
  assert.equal(laterVersion("1.0", "0.99"), "1.0");
  assert.equal(laterVersion("0.99", "1.0"), "1.0");
  assert.equal(laterVersion("2.1", "1.5"), "2.1");
  assert.equal(laterVersion("0.1", "0.1"), "0.1");
});

test("a project whose name isn't a string is titled Untitled", async () => {
  for (const name of [5, null, true, ["x"]]) {
    const text = JSON.stringify({ ...JSON.parse(projectToJson(emptyProject("x"))), name });
    const { bytes } = await writeProjectFile(text, null, OPTIONS);
    assert.equal((await manifestOf(bytes)).document.title, "Untitled", String(name));
  }
});

// .spindle plan PR 5: the mesh cache, written from what is drawn, read back to be compared with the rebuild, never carried.
const TRIANGLE = { id: "body:feature-1", number: 1, faces: ["face:feature-1/bottom", null], positions: [0, 0, 0, 10, 0, 0, 0, 0.1, 0], indices: [0, 1, 2], triangleFaces: [0] };

test("a save with the bodies drawn writes the mesh cache straight after the history, stamped with its SHA-256 and kernel", async () => {
  const text = projectToJson(emptyProject("Bracket"));
  const written = await writeProjectFile(text, null, { ...OPTIONS, mesh: { kernel: "0.33.102", bodies: [TRIANGLE] } });
  const { bytes, carry } = written;
  assert.ok(!("meshLeftOut" in written), "nothing left out, nothing said");
  assert.deepEqual(namesOf(bytes), ["mimetype", "manifest.json", "project.json", "mesh.json", "mesh.bin"]);
  const h = await sha(enc(text));
  const parts = (await manifestOf(bytes)).parts;
  assert.deepEqual(parts.slice(1).map((p: any) => [p.path, p.role, p.mediaType, p.source]), [
    ["mesh.json", "mesh", "application/json", { historySha256: h, kernel: "0.33.102" }],
    ["mesh.bin", "mesh-data", "application/octet-stream", undefined],
  ]);
  assert.equal(parts[2].size, 52); // 9 floats, 3 indices, 1 face
  const read = await readProjectFile(bytes);
  assert.deepEqual(read.dropped, []);
  assert.equal(read.mesh!.source.kernel, "0.33.102");
  assert.equal(read.mesh!.source.historySha256, h);
  assert.deepEqual([...read.mesh!.bodies[0].positions], [0, 0, 0, 10, 0, 0, 0, Math.fround(0.1), 0]);
  assert.deepEqual(read.mesh!.bodies[0].faces, ["face:feature-1/bottom", null]);
  // The cache is never carried: neither the next save's carry nor the opened file's holds it.
  for (const c of [carry, read.carry!]) {
    assert.deepEqual(c.manifest.parts.map((p) => p.role), ["history"]);
    assert.equal(c.parts.size, 0);
  }
  // Saved again with nothing drawn now (a rebuild under way): no cache, not even the last one.
  assert.deepEqual(namesOf((await writeProjectFile(text, read.carry, OPTIONS)).bytes), ["mimetype", "manifest.json", "project.json"]);
  assert.deepEqual(namesOf((await writeProjectFile(text, carry, { ...OPTIONS, mesh: null })).bytes), ["mimetype", "manifest.json", "project.json"]);
});

test("the cache goes before carried parts, and a carried part under a cache's name keeps it: no cache then", async () => {
  const withView = await readProjectFile(await pkg());
  const { bytes } = await writeProjectFile(dec(withView.history), withView.carry, { ...OPTIONS, mesh: { kernel: "k", bodies: [TRIANGLE] } });
  assert.deepEqual(namesOf(bytes), ["mimetype", "manifest.json", "z-history.json", "mesh.json", "mesh.bin", "a-view.json"]);
  // Paths are told apart ignoring case (zip.ts nameKey): a carried "Mesh.json" is the cache's path too, and every save of the
  // design failed as "listed twice" (app-wide hunt 2026-12-22, A3-5).
  for (const clash of ["mesh.json", "mesh.bin", "Mesh.json", "MESH.BIN"]) {
    const opened = await readProjectFile(await pkg((m, parts) => {
      m.parts.push({ path: clash, role: "older-writers-part", mediaType: "application/octet-stream", size: 0, sha256: "" });
      parts.set(clash, enc("theirs"));
    }));
    const out = await writeProjectFile(dec(opened.history), opened.carry, { ...OPTIONS, mesh: { kernel: "k", bodies: [TRIANGLE] } });
    assert.match(out.meshLeftOut!, /already holds a part named mesh.json or mesh.bin/);
    assert.deepEqual(namesOf(out.bytes), ["mimetype", "manifest.json", "z-history.json", "a-view.json", clash]);
    assert.equal((await readProjectFile(out.bytes)).mesh, null);
  }
});

test("a mesh the reader would drop is never written: the file saves without a cache and says why", async () => {
  const text = projectToJson(emptyProject("Bracket"));
  for (const bad of [{ positions: [0, 0, 0, NaN, 0, 0, 0, 1, 0] }, { indices: [0, 1, 7] }, { positions: [2e6, 0, 0, 0, 0, 0, 0, 1, 0] }]) {
    const out = await writeProjectFile(text, null, { ...OPTIONS, mesh: { kernel: "k", bodies: [{ ...TRIANGLE, ...bad }] } });
    assert.match(out.meshLeftOut!, /would be dropped on reading/);
    assert.deepEqual(namesOf(out.bytes), ["mimetype", "manifest.json", "project.json"]);
  }
  // Anything else going wrong is no reason to save quietly without a cache: it reaches the caller as it is.
  const throwing = { ...TRIANGLE, positions: { get length(): number { throw new RangeError("not a mesh"); } } as unknown as number[] };
  await assert.rejects(() => writeProjectFile(text, null, { ...OPTIONS, mesh: { kernel: "k", bodies: [throwing] } }), RangeError);
});

test("a mesh cache past the largest part a package holds is left out: the file saves without one and says why", async () => {
  // App-wide hunt 2026-12-22, A3-4: a drawn mesh over 256 MB (about 17 million triangles) failed the whole save. The bodies
  // only claim their sizes: the writer refuses before it reads a number, so nothing that big is made here.
  const text = projectToJson(emptyProject("Bracket"));
  const huge = { length: 3 * 23_000_000 } as unknown as number[];
  const out = await writeProjectFile(text, null, { ...OPTIONS, mesh: { kernel: "k", bodies: [{ ...TRIANGLE, positions: huge }] } });
  assert.match(out.meshLeftOut!, /too large/);
  assert.deepEqual(namesOf(out.bytes), ["mimetype", "manifest.json", "project.json"]);
});

test("the reader keeps both mesh parts or neither, so an opened package never has half a mesh cache", async () => {
  // meshOf reads the mesh cache only when both its parts were kept: readPackage drops the mesh-data part with its mesh part
  // and the mesh part with its mesh-data part, so no package reaches it with one alone (bug-reports #28 explains the
  // mutants of that check by this). A mesh-data part cut short leaves the mesh part unreadable: both go.
  const h = await sha(HISTORY);
  const { encodeMeshCache } = await import("@fission/open-format");
  const opened = await readProjectFile(await pkg((m, parts) => {
    const source = { historySha256: h, kernel: "0.1.0" };
    const { json, bin } = encodeMeshCache({ source, bodies: [TRIANGLE] });
    m.parts.push({ path: "mesh.json", role: "mesh", mediaType: "application/json", size: 0, sha256: "", source }, { path: "mesh.bin", role: "mesh-data", mediaType: "application/octet-stream", size: 0, sha256: "" });
    parts.set("mesh.json", json);
    parts.set("mesh.bin", bin.slice(0, bin.length - 4));
  }));
  assert.equal(opened.mesh, null);
  assert.equal(opened.dropped.length, 2);
  assert.match(opened.dropped[0], /^mesh\.json \(mesh\) dropped: /);
  assert.equal(opened.dropped[1], "mesh.bin (mesh-data) dropped: its mesh part is missing or dropped");
  assert.deepEqual([...opened.history], [...HISTORY]);
});

test("a stale mesh cache (another history's) is dropped on open with the reader's words; a fresh one is kept", async () => {
  const h = await sha(HISTORY);
  const { encodeMeshCache } = await import("@fission/open-format");
  const withMesh = (stamp: string) => pkg((m, parts) => {
    const source = { historySha256: stamp, kernel: "0.1.0" };
    const { json, bin } = encodeMeshCache({ source, bodies: [TRIANGLE] });
    m.parts.push({ path: "mesh.json", role: "mesh", mediaType: "application/json", size: 0, sha256: "", source }, { path: "mesh.bin", role: "mesh-data", mediaType: "application/octet-stream", size: 0, sha256: "" });
    parts.set("mesh.json", json);
    parts.set("mesh.bin", bin);
  });
  const fresh = await readProjectFile(await withMesh(h));
  assert.equal(fresh.mesh!.bodies.length, 1);
  assert.deepEqual(fresh.dropped, []);
  const stale = await readProjectFile(await withMesh("b".repeat(64)));
  assert.equal(stale.mesh, null);
  assert.deepEqual(stale.dropped, ["mesh.json (mesh) dropped: it was made from another history (stale)", "mesh.bin (mesh-data) dropped: its mesh part is missing or dropped"]);
  // The design opens all the same: the history, byte for byte.
  assert.deepEqual([...stale.history], [...HISTORY]);
});

test("what this app doesn't know in a package is said, kept by a save, and left out once asked to", async () => {
  const bytes = await pkg((m, parts) => {
    drop(m, parts, "a-view.json");
    m.parts.push({ path: "extra.bin", role: "com-example", mediaType: "application/octet-stream", size: 0, sha256: "" });
    parts.set("extra.bin", enc("x"));
    m.document.colour = "red";
    m.generator.build = "7"; // a save writes its own generator, so this never goes on
  });
  const read = await readProjectFile(bytes);
  const unknown = ["a part SpindleLabs doesn't know (extra.bin)", "a detail SpindleLabs doesn't know (document.colour)"];
  assert.deepEqual(read.unknown, unknown);
  assert.deepEqual(read.notKept, [], "asked about on its own, not said twice");
  const options: WriteOptions = { now: "2026-12-22T00:00:00Z", generator: { name: "SpindleLabs", version: "1" }, newId: () => "x" };
  const text = new TextDecoder().decode(HISTORY);
  const kept = await readProjectFile((await writeProjectFile(text, read.carry, options)).bytes);
  assert.deepEqual(kept.unknown, unknown, "kept unless asked");
  const left = await writeProjectFile(text, leaveOutUnknown(read.carry!), options);
  const again = await readProjectFile(left.bytes);
  assert.deepEqual(again.unknown, []);
  assert.deepEqual([...again.history], [...HISTORY]);
  assert.equal(again.carry!.manifest.document.id, read.carry!.manifest.document.id, "still the same document");
  assert.equal("colour" in left.carry.manifest.document, false);
});

test("the names of unknown things are cut to plain, short words, and only three are named", async () => {
  const read = await readProjectFile(await pkg((m, parts) => {
    drop(m, parts, "a-view.json");
    for (const key of ["a", "b\n\u202e<b>", "c".repeat(60), "d", "e"]) m[key] = 1;
  }));
  // 5 fields: three named (the second's line break, turn-around mark and brackets shown as ?), the third cut at 40.
  assert.deepEqual(read.unknown, [`5 details SpindleLabs doesn't know (a, b???b?, ${"c".repeat(39)}… and 2 more)`]);
  assert.equal(unknownQuestion(["a part SpindleLabs doesn't know (x)"]), "This file also holds a part SpindleLabs doesn't know (x). Save keeps such things, so they go to whoever you give the file to. Leave them out?");
});

test("a name of exactly 40 characters is shown whole, one of 41 cut; three names leave none to count", async () => {
  const read = await readProjectFile(await pkg((m, parts) => {
    drop(m, parts, "a-view.json");
    for (const key of ["a", "c".repeat(40), "d".repeat(41)]) m[key] = 1;
  }));
  assert.deepEqual(read.unknown, [`3 details SpindleLabs doesn't know (a, ${"c".repeat(40)}, ${"d".repeat(39)}…)`]);
});

test("a plain file is handed back with nothing to say about it", async () => {
  const bytes = new TextEncoder().encode("{}");
  assert.deepEqual(await readProjectFile(bytes), { kind: "plain", history: bytes, notKept: [], unknown: [], carry: null, mesh: null, dropped: [] });
});
