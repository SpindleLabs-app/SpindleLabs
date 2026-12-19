// Saving .spindle packages (.spindle plan PR 4): what Save writes (core writeProjectFile) checked by a second
// implementation, the Python judge (judge/package_judge.py: zipfile, zlib.crc32, hashlib.sha256), and by unzip -t, for
// the hand-written golden files and for seeded random projects weighted to hard numbers. Each goes save, open, save:
// every number comes back identical (Object.is), the history part is the plain file byte for byte, the second package
// is the first byte for byte, and plain to package to plain to package changes no byte.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectFromJson, projectToJson, readProjectFile, writeProjectFile, type WriteOptions } from "@fission/core";
import { readPackage } from "@fission/open-format";
import { numberProject, numbersIn, READERS, toBits, validProjectText } from "../src/project-fuzz.ts";
import { seeded } from "../src/index.ts";

const JUDGE = join(import.meta.dirname, "../judge/package_judge.py");
const GOLDEN = join(import.meta.dirname, "../../core/test/fixtures/exact-json");
const GOLDEN_FILES = ["empty", "box", "numbers"].map((n) => join(GOLDEN, `${n}.spindlelabs.json`));
const tmp = mkdtempSync(join(tmpdir(), "package-save-"));
const OPTIONS: WriteOptions = { now: "2026-12-17T00:00:00Z", generator: { name: "SpindleLabs", version: "test" }, newId: () => "11111111-2222-4333-8444-555555555555" };
const enc = new TextEncoder();
const dec = new TextDecoder();
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const run = (cmd: string, args: string[]) => spawnSync(cmd, args, { encoding: "utf8" });
/** The judge's check and unzip -t on a saved package; `plain` is the text its history part must be. */
function judged(bytes: Uint8Array, plain: string, name: string) {
  const pkg = join(tmp, `${name}.spindle`);
  const txt = join(tmp, `${name}.spindlelabs.json`);
  writeFileSync(pkg, bytes);
  writeFileSync(txt, plain);
  const judge = run("python3", ["-I", JUDGE, "check", pkg, txt]);
  assert.equal(judge.status, 0, `judge: ${judge.stdout}${judge.stderr}`);
  const unzip = run("unzip", ["-t", pkg]);
  assert.equal(unzip.status, 0, `unzip -t: ${unzip.stdout}${unzip.stderr}`);
  assert.match(unzip.stdout, /No errors detected/);
}

/** Save, open, save: null when every rule holds, else what broke. */
async function saveOpenSave(text: string) {
  const first = await writeProjectFile(text, null, OPTIONS);
  const read = await readProjectFile(first.bytes);
  if (read.kind !== "package") return "not read as a package";
  if (!same(read.history, enc.encode(text))) return "history part is not the plain file byte for byte";
  const opened = projectToJson(projectFromJson(read.history, READERS));
  if (opened !== text) return "the plain save after opening differs";
  const second = await writeProjectFile(opened, read.carry, { ...OPTIONS, now: "2027-01-01T00:00:00Z" });
  if (!same(second.bytes, first.bytes)) return "the second package is not the first byte for byte";
  return null;
}

test("golden: each hand-written file saved as a package passes the Python judge and unzip -t, and comes back byte for byte", async () => {
  for (const file of GOLDEN_FILES) {
    const text = readFileSync(file, "utf8");
    const { bytes } = await writeProjectFile(text, null, OPTIONS);
    judged(bytes, text, file.split("/").pop()!);
    assert.equal(await saveOpenSave(text), null, file);
  }
});

test("seeded: random projects of hard numbers go save, open, save with every number's bits kept", async () => {
  const r = seeded(0x5a7e_0004n);
  for (let i = 0; i < 60; i++) {
    const { project } = numberProject(r, 40);
    const text = projectToJson(project);
    assert.equal(await saveOpenSave(text), null, `case ${i}`);
    const read = await readProjectFile((await writeProjectFile(text, null, OPTIONS)).bytes);
    const was = new Map(numbersIn(project));
    for (const [path, x] of numbersIn(projectFromJson(read.history, READERS))) {
      if (!was.has(path)) continue;
      assert.ok(Object.is(was.get(path), x), `case ${i} ${path}: ${toBits(was.get(path)!).toString(16)} came back ${toBits(x).toString(16)}`);
    }
    if (i % 10 === 0) judged((await writeProjectFile(text, null, OPTIONS)).bytes, text, `numbers-${i}`);
  }
});

test("seeded: random valid projects (every workspace, every shape) go save, open, save unchanged and pass the judge", async () => {
  const r = seeded(0x5a7e_0005n);
  let opened = 0;
  for (let i = 0; i < 120; i++) {
    let text: string;
    try {
      text = projectToJson(projectFromJson(validProjectText(r), READERS));
    } catch {
      continue; // a case the readers refuse (the fuzzer's makes some on purpose): nothing to save
    }
    opened++;
    assert.equal(await saveOpenSave(text), null, `case ${i}`);
    if (opened % 8 === 0) judged((await writeProjectFile(text, null, OPTIONS)).bytes, text, `valid-${i}`);
  }
  assert.ok(opened >= 60, `only ${opened} of 120 opened`);
});

test("the judge and unzip catch a saved package that breaks a rule (the checks can fail)", async () => {
  const text = readFileSync(GOLDEN_FILES[1], "utf8");
  const { bytes } = await writeProjectFile(text, null, OPTIONS);
  const fails = (b: Uint8Array, plain: string, name: string) => {
    const pkg = join(tmp, `${name}.spindle`);
    const txt = join(tmp, `${name}.json`);
    writeFileSync(pkg, b);
    writeFileSync(txt, plain);
    return run("python3", ["-I", JUDGE, "check", pkg, txt]).status !== 0;
  };
  // Another history than the one saved.
  assert.ok(fails(bytes, `${text} `, "other-history"));
  // A byte of the last entry's data flipped: its CRC-32 no longer matches.
  const flipped = bytes.slice();
  const read = await readPackage(bytes);
  assert.ok(read.parts.size === 1);
  flipped[bytes.length - 200] ^= 0x01;
  assert.ok(fails(flipped, text, "flipped"));
  const unzip = (b: Uint8Array) => {
    const pkg = join(tmp, "unzip-flip.spindle");
    writeFileSync(pkg, b);
    return run("unzip", ["-t", pkg]).status;
  };
  assert.notEqual(unzip(flipped), 0);
  // A package with a part before the history: the judge says the history is not straight after the manifest.
  const { writePackage } = await import("@fission/open-format");
  const manifest = structuredClone(read.manifest);
  manifest.parts.unshift({ path: "a-view.json", role: "view", mediaType: "application/json", size: 0, sha256: "" });
  const parts = new Map(read.parts);
  parts.set("a-view.json", enc.encode("{}"));
  const viewFirst = await writePackage({ manifest, parts });
  assert.ok(fails(viewFirst, text, "view-first"));
  assert.ok(!fails(bytes, text, "good"));
  assert.equal(dec.decode(bytes.subarray(30, 38)), "mimetype");
});
