// Opening .spindle packages (.spindle plan PR 3): Open reads a package's history part and ignores its caches. Checked
// against the Python judge (judge/package_judge.py, a second implementation using zipfile, zlib.crc32 and hashlib) both
// ways: Python writes packages for SpindleLabs to open, and reads the packages SpindleLabs's open format writes. Then
// seeded number round trips through packages, the malformed-package fuzzer, real files damaged at every kind of spot,
// a cache that lies, and proof that each check can fail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { notKeptWords, PackageRefused, projectFromJson, projectToJson, readProjectFile, REFUSAL_WORDS, type DataReader } from "@fission/core";
import { assembleZip, ERROR_CODES, plainToPackage, readPackage, sha256Hex } from "@fission/open-format";
import { brepJson, png } from "../../open-format/test/helpers.ts";
import { BYTE_DAMAGE, damageBytes, goodEntries, JSON_BREAKS, numbersThroughPackage, packageFuzzRound, packageOutcome, STRUCTURE_BREAKS, breakStructure } from "../src/package-fuzz.ts";
import { numberProject, READERS } from "../src/project-fuzz.ts";
import { seeded } from "../src/index.ts";

const JUDGE = join(import.meta.dirname, "../judge/package_judge.py");
const GOLDEN = join(import.meta.dirname, "../../core/test/fixtures/exact-json");
const REPO = join(import.meta.dirname, "../../..");
const GOLDEN_FILES = ["empty", "box", "numbers"].map((n) => join(GOLDEN, `${n}.spindlelabs.json`));
const tmp = mkdtempSync(join(tmpdir(), "package-open-"));
const judge = (...args: string[]) => {
  const run = spawnSync("python3", ["-I", JUDGE, ...args], { encoding: "utf8" });
  assert.equal(run.status, 0, `${args.join(" ")}\n${run.stdout}${run.stderr}`);
  return run.stdout;
};
const unzipTest = (file: string) => {
  const run = spawnSync("unzip", ["-t", file], { encoding: "utf8" });
  assert.equal(run.status, 0, `unzip -t ${file}\n${run.stdout}${run.stderr}`);
  assert.match(run.stdout, /No errors detected/);
};
const bytesOf = (file: string) => new Uint8Array(readFileSync(file));
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Opens `bytes` as Open does and saves the project again. */
async function openAndSave(bytes: Uint8Array, readers: readonly DataReader[] = READERS) {
  const read = await readProjectFile(bytes);
  return { read, saved: projectToJson(projectFromJson(read.history, readers)) };
}

test("hand-worked: the judge's stored package of the empty project is the size the zip layout says", () => {
  const plain = GOLDEN_FILES[0];
  const out = join(tmp, "empty-struct.spindle");
  judge("write-struct", plain, out);
  const bytes = bytesOf(out);
  // The manifest is the second entry; its length is read from its local header (bytes 77 + 22..26, little-endian).
  const manifestLength = new DataView(bytes.buffer, bytes.byteOffset).getUint32(77 + 22, true);
  const history = bytesOf(plain).length;
  // Local headers: 30 bytes + name + data each; central headers: 46 + name each; end record: 22.
  const local = 30 + 8 + 39 + (30 + 13 + manifestLength) + (30 + 12 + history);
  const central = 46 + 8 + (46 + 13) + (46 + 12);
  assert.equal(bytes.length, local + central + 22);
  // The end record's directory offset is where the local entries stop.
  assert.equal(new DataView(bytes.buffer, bytes.byteOffset).getUint32(bytes.length - 22 + 16, true), local);
  unzipTest(out);
});

test("golden: packages Python writes (stored by hand, and deflated by zipfile) open to the plain file's exact bytes and project", async () => {
  for (const plain of GOLDEN_FILES) {
    const text = bytesOf(plain);
    const fromPlain = projectToJson(projectFromJson(text, READERS));
    for (const mode of ["write-struct", "write-zipfile"]) {
      const out = join(tmp, `${mode}-${plain.split("/").pop()}.spindle`);
      judge(mode, plain, out);
      unzipTest(out);
      const { read, saved } = await openAndSave(bytesOf(out));
      assert.equal(read.kind, "package", out);
      assert.ok(same(read.history, text), `${out}: history not the plain file byte for byte`);
      assert.equal(saved, fromPlain, out);
      assert.deepEqual(read.notKept, []);
    }
  }
  // The numbers project's awkward values, read through Python's package: −0 stays −0, 5e-324 and 2⁵³ to the bit.
  const out = join(tmp, "numbers-zipfile.spindle");
  judge("write-zipfile", GOLDEN_FILES[2], out);
  const project = projectFromJson((await readProjectFile(bytesOf(out))).history, READERS);
  const points = (project.workspaces.design as { sketches: { points: { x: number; y: number }[] }[] }).sketches[0].points;
  assert.ok(Object.is(points[0].x, -0) && points[0].y === 5e-324 && points[1].x === 1e21 && points[1].y === 0.1 + 0.2 && points[2].x === 9007199254740992 && Object.is(points[2].y, -0));
});

test("golden: packages SpindleLabs's open format writes pass Python's zipfile, zlib CRC-32, hashlib SHA-256 and unzip -t", async () => {
  for (const plain of [...GOLDEN_FILES, join(REPO, "apps/fission/src/demo/drone.spindle")]) {
    const out = join(tmp, `ours-${plain.split("/").pop()}.spindle`);
    const pkg = await plainToPackage(bytesOf(plain), { created: "2026-12-16T00:00:00Z" });
    writeFileSync(out, pkg);
    assert.match(judge("check", out, plain), /^OK .*history identical/);
    unzipTest(out);
    // Plain to package and back: the history is the plain file, byte for byte.
    assert.ok(same((await readProjectFile(pkg)).history, bytesOf(plain)));
  }
});

test("a plain file is handed on untouched, and old names' files still open", async () => {
  for (const file of [...GOLDEN_FILES, join(REPO, "apps/fission/e2e/saved.spindle")]) {
    const b = bytesOf(file);
    const read = await readProjectFile(b);
    assert.equal(read.kind, "plain");
    assert.equal(read.history, b); // the very same bytes, not a copy
  }
});

test("caches are ignored: a fresh cache with its geometry quietly moved, a stale cache and a picture change nothing the design opens as", async () => {
  const plain = GOLDEN_FILES[1];
  const history = bytesOf(plain);
  const sha = await sha256Hex(history);
  // A cache made from this very history (its hash matches), but every coordinate moved 1 mm: the history must win.
  const moved = brepJson(sha) as { bodies: { vertices: number[][]; faces: { surface: { origin: number[] } }[] }[] };
  for (const b of moved.bodies) {
    b.vertices = b.vertices.map(([x, y, z]) => [x + 1, y, z]);
    for (const f of b.faces) f.surface.origin = [f.surface.origin[0] + 1, f.surface.origin[1], f.surface.origin[2]];
  }
  const fresh = join(tmp, "fresh-brep.json");
  const stale = join(tmp, "stale-brep.json");
  const picture = join(tmp, "thumb.png");
  writeFileSync(fresh, JSON.stringify(moved));
  writeFileSync(stale, JSON.stringify(brepJson("0".repeat(64))));
  writeFileSync(picture, png(200));
  const fromPlain = projectToJson(projectFromJson(history, READERS));
  for (const options of [["--brep", fresh], ["--stale-brep", stale], ["--thumbnail", picture], ["--brep", fresh, "--thumbnail", picture]]) {
    const out = join(tmp, `cache-${options.join("").replace(/[^a-z]/g, "")}.spindle`);
    judge("write-struct", plain, out, ...options);
    const { read, saved } = await openAndSave(bytesOf(out));
    assert.ok(same(read.history, history), options.join(" "));
    assert.equal(saved, fromPlain, options.join(" "));
    // The reference reader does see the cache: kept when fresh, dropped with a warning when stale.
    const ref = await readPackage(bytesOf(out));
    if (options[0] === "--stale-brep") assert.deepEqual(ref.warnings.map((w) => w.code), ["stale-cache"]);
    else if (options[0] === "--brep") assert.ok(ref.parts.has("cache/brep.json"), "a fresh cache is still in the package: the opener chose to ignore it");
    assert.deepEqual(read.notKept, options.includes("--thumbnail") ? ["its picture (until the design changes)"] : []);
  }
});

test("what a plain save leaves out of an opened package is said in words", async () => {
  const out = join(tmp, "licensed.spindle");
  const picture = join(tmp, "thumb2.png");
  writeFileSync(picture, png(100));
  judge("write-struct", GOLDEN_FILES[1], out, "--licence", "CC-BY-4.0", "--author", "Ben P", "--thumbnail", picture);
  const read = await readProjectFile(bytesOf(out));
  assert.deepEqual(read.notKept, ["its licence (CC-BY-4.0)", "its author", "its picture (until the design changes)"]);
  assert.equal(notKeptWords(read.notKept), "This package also holds its licence (CC-BY-4.0), its author and its picture (until the design changes). Save keeps them in the file, but the copy this browser keeps holds the design only, so save before you reload or close this tab, or a later save leaves them out.");
  assert.equal(notKeptWords(["its picture"]), "This package also holds its picture. Save keeps it in the file, but the copy this browser keeps holds the design only, so save before you reload or close this tab, or a later save leaves it out.");
  assert.equal(notKeptWords([]), "");
});

test("every refusal code has its own words, and a refused package names its code", async () => {
  assert.deepEqual(Object.keys(REFUSAL_WORDS).sort(), [...ERROR_CODES].sort());
  for (const [code, words] of Object.entries(REFUSAL_WORDS)) assert.ok(words.length > 10 && !/[.]$/.test(words), code);
  const zip3mf = assembleZip([{ name: "3D/3dmodel.model", method: 0, crc: 0, uncompressedSize: 0, data: new Uint8Array() }]);
  await assert.rejects(() => readProjectFile(zip3mf), (e: unknown) => e instanceof PackageRefused && e.code === "mimetype-not-first" && e.message === "can't open this package: it is a zip file, but not a SpindleLabs package (error code mimetype-not-first)");
});

test("seeded: hard doubles in real projects come back to the bit through a package, and the save after is the first", async () => {
  for (const seed of [3n, 0x5eedn, 20261216n]) {
    const r = seeded(seed);
    for (let i = 0; i < 25; i++) {
      const { project } = numberProject(r, 400);
      assert.equal(await numbersThroughPackage(project), null, `seed ${seed} case ${i}`);
    }
  }
});

test("fuzz: structure breaks, byte damage and broken history JSON each open the same or refuse with one code, in time", async () => {
  const cases = Number(process.env.PACKAGE_FUZZ_CASES ?? 300);
  const history = bytesOf(join(REPO, "apps/fission/src/demo/drone.spindle"));
  const all: Record<string, number> = {};
  for (const seed of [1n, 77n]) {
    const { counts, failures } = await packageFuzzRound(seed, cases, history);
    assert.deepEqual(failures.map((f) => `seed ${f.seed} case ${f.case} (${f.what}): ${JSON.stringify(f.outcome)}`), []);
    for (const [k, n] of Object.entries(counts)) all[k] = (all[k] ?? 0) + n;
  }
  // The fuzzer reaches many different refusals, and some damage it does leaves the file opening the same (a flip in
  // the central directory's unused attributes, say).
  const codes = Object.keys(all).filter((k) => k.startsWith("refused:"));
  assert.ok(codes.length >= 15, `only ${codes.join(", ")}`);
  for (const code of ["crc-mismatch", "compression-method", "path-traversal", "duplicate-entry", "zip64", "bad-zip", "duplicate-key", "too-deep", "invalid-utf8", "bom", "bad-json", "number-out-of-range"]) {
    assert.ok(all[`refused:${code}`], `no case was refused as ${code}: ${JSON.stringify(all)}`);
  }
  assert.ok(STRUCTURE_BREAKS.length >= 15 && BYTE_DAMAGE.length >= 7 && JSON_BREAKS.length >= 10);
});

test("real files damaged everywhere: every cut, and a seeded sample of flipped bytes, never opens different", async () => {
  // Every offset of a small real project's package (the drone frame), and the robot arm's head, tail and a sample.
  const drone = await plainToPackage(bytesOf(join(REPO, "apps/fission/src/demo/drone.spindle")), { created: "2026-12-16T00:00:00Z" });
  const droneHistory = bytesOf(join(REPO, "apps/fission/src/demo/drone.spindle"));
  const counts = { same: 0, refused: 0 };
  const step = Number(process.env.PACKAGE_CUT_STEP ?? 97); // 1 for every offset (about 10 minutes)
  for (let cut = 0; cut < drone.length; cut += cut < 200 || cut > drone.length - 200 ? 1 : step) {
    const o = await packageOutcome(drone.subarray(0, cut), droneHistory);
    // A cut zip always loses its end record; cut inside "PK\x03\x04" it reads as plain text, which isn't a project.
    assert.ok(o.kind === "refused" || (cut < 4 && o.kind === "history refused"), `cut at ${cut} of ${drone.length}: ${JSON.stringify(o)}`);
    counts.refused++;
  }
  const r = seeded(2026n);
  for (let i = 0; i < 400; i++) {
    const at = Math.floor(r.next() * drone.length);
    const flipped = drone.slice();
    flipped[at] ^= 1 << Math.floor(r.next() * 8);
    const o = await packageOutcome(flipped, droneHistory);
    if (o.kind === "same") counts.same++;
    else if (o.kind === "refused") counts.refused++;
    else assert.fail(`bit flip at ${at}: ${JSON.stringify(o)}`);
  }
  assert.ok(counts.refused > 400 && counts.same > 0, JSON.stringify(counts)); // some flips land where no reader looks
  const armText = bytesOf(join(REPO, "workspaces/design/src/samples/robot-arm.spindle"));
  const arm = await plainToPackage(armText, { created: "2026-12-16T00:00:00Z" });
  for (let i = 0; i < 60; i++) {
    const o = await packageOutcome(damageBytes(r, arm, BYTE_DAMAGE[i % BYTE_DAMAGE.length]), armText, READERS, 5000);
    assert.ok(o.kind === "same" || o.kind === "refused", `robot arm damage ${i}: ${JSON.stringify(o)}`);
  }
});

test("deliberate breaks: an opener that takes the wrong part, trusts a damaged file, or crashes is caught", async () => {
  const history = bytesOf(GOLDEN_FILES[1]);
  const view = new TextEncoder().encode('{"version":1}');
  const good = assembleZip(await goodEntries({ history, parts: [{ path: "aa.json", role: "view", mediaType: "application/json", data: view }] }));
  const asOpener = (pick: (p: Awaited<ReturnType<typeof readPackage>>) => Uint8Array) => async (bytes: Uint8Array) => {
    const p = await readPackage(bytes);
    return { kind: "package" as const, history: pick(p), notKept: [], carry: null };
  };
  // An opener that takes the last part, whatever its role: its view part isn't the history, and is called different
  // (or refused, as the view's JSON isn't a project).
  const lastPart = asOpener((p) => p.parts.get(p.manifest.parts[p.manifest.parts.length - 1].path)!);
  assert.notEqual((await packageOutcome(good, history, READERS, 2000, lastPart)).kind, "same");
  assert.equal((await packageOutcome(good, history)).kind, "same");
  // An opener that hands back another good project in place of this one is "different".
  const other = bytesOf(GOLDEN_FILES[0]);
  assert.equal((await packageOutcome(good, history, READERS, 2000, asOpener(() => other))).kind, "different");
  // An opener that throws something other than a refusal of ours is a crash, and one that takes too long is too slow.
  const crashing = async () => { throw new TypeError("x is undefined"); };
  assert.equal((await packageOutcome(good, history, READERS, 2000, crashing)).kind, "crash");
  const slow = async (b: Uint8Array) => { await new Promise((r) => setTimeout(r, 60)); return readProjectFile(b); };
  assert.equal((await packageOutcome(good, history, READERS, 50, slow)).kind, "too slow");
  // An opener that skipped CRC-32 checks (reading the stored bytes as they are) opens a flipped-bit history as different.
  const crcBroken = await breakStructure(seeded(5n), await goodEntries({ history }), "bad CRC-32");
  const flipped = (await goodEntries({ history })).map((e) => ({ ...e }));
  flipped[2].data = flipped[2].data.slice();
  flipped[2].data[40] ^= 0x01; // a digit in the history changes; the CRC-32 is still the old one
  const trusting = async (bytes: Uint8Array) => ({ kind: "package" as const, history: bytes.subarray(bytes.indexOf(0x7b, 77 + 30)).subarray(0, history.length), notKept: [], carry: null });
  assert.equal((await packageOutcome(assembleZip(flipped), history)).kind, "refused");
  assert.notEqual((await packageOutcome(assembleZip(flipped), history, READERS, 2000, trusting)).kind, "same");
  assert.equal((await packageOutcome(assembleZip(crcBroken), history)).kind, "refused");
});
