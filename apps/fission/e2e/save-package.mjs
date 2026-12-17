// Browser check of saving .spindle packages (.spindle plan PR 4). Save writes a package: "mimetype" stored first (the
// first bytes tell it from a plain file), manifest.json, then the history straight after it; the Python judge
// (packages/testing/judge/package_judge.py: zipfile, zlib, hashlib) and unzip -t pass it. File > Save as plain JSON
// writes the history alone, byte for byte the package's history part. Saving an unchanged design again, or opening the
// file in a fresh tab and saving it, gives the very same bytes; a change keeps the document id and created time and
// moves the revision. An opened package's licence and author are carried into its save. Old .spindlelabs.json,
// .panosolid.json and .fission.json files still open. 1280 px with the mouse and 375 px with taps. In e2e:engines too:
// each engine's save of one fixed package is compared with what Node writes from the same inputs, part by part (must
// match) and as whole bytes (each engine's own DEFLATE: printed, as the plan only promises identical package bytes from
// one compressor; the unpacked bytes and their SHA-256 are the promise).
// PR 5: Save adds the mesh cache of the bodies drawn; an opened package's cache is compared with the rebuild and logged,
// the rebuild always shown (a cache quietly moved, with every hash right, is caught); a stale cache is dropped.
// PR 5c: the solid cache (brep.json) too: the kernel's exact text of the bodies drawn, compared with the rebuild's text.
// Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preview } from "vite";
import { readProjectFile, writeProjectFile } from "../../../packages/core/src/index.ts";
import { readPackage, writePackage } from "../../../packages/open-format/src/index.ts";
import { browserName, launch } from "./browser.mjs";
import { pinProperties } from "./properties.mjs";
import { historyBytes, isPackage, manifestOf, packageEntries } from "./saved-project.mjs";
import { chooseFile, closePanels, openPanel, startWithBox } from "./start.mjs";

const JUDGE = new URL("../../../packages/testing/judge/package_judge.py", import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), "save-package-"));
const sha = (b) => createHash("sha256").update(b).digest("hex");
/** The Python judge's check of a saved package against the plain text its history must be, and unzip -t. */
function judged(pkg, plain, name) {
  const p = join(tmp, `${name}.spindle`);
  const t = join(tmp, `${name}.spindlelabs.json`);
  writeFileSync(p, pkg);
  writeFileSync(t, plain);
  const judge = spawnSync("python3", ["-I", JUDGE, "check", p, t], { encoding: "utf8" });
  assert.equal(judge.status, 0, `judge: ${judge.stdout}${judge.stderr}`);
  const unzip = spawnSync("unzip", ["-t", p], { encoding: "utf8" });
  assert.equal(unzip.status, 0, `unzip -t: ${unzip.stdout}${unzip.stderr}`);
}
function pythonPackage(plain, ...options) {
  const input = join(tmp, "plain-in.json");
  const out = join(tmp, "python.spindle");
  writeFileSync(input, plain);
  const run = spawnSync("python3", ["-I", JUDGE, "write-struct", input, out, ...options], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return readFileSync(out);
}

const server = await preview({ preview: { port: 4422, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4422/";
const browser = await launch();
const errors = [];

async function fresh(width, tap, box = true) {
  const context = await browser.newContext({ viewport: { width, height: tap ? 812 : 800 }, hasTouch: tap, acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(url);
  await startWithBox(page, tap); // the 40 × 30 × 20 box, inserted
  if (!tap) await pinProperties(page);
  return page;
}
async function typeWidth(page, mm, tap) {
  if (tap) await openPanel(page, "properties", true);
  await page.fill("#width", mm);
}
const volume = (page, text) => page.waitForFunction((t) => document.querySelector("#volume")?.textContent === t, text);
const open = (page, name, buffer) => page.setInputFiles("#open-file", { name, mimeType: "application/octet-stream", buffer });
/** File > `id` (Save, Save as plain JSON), the download's name and bytes. */
async function saveBy(page, id, tap) {
  if (tap) await closePanels(page, true); // the Properties sheet covers the bar at phone width
  const [download] = await Promise.all([page.waitForEvent("download"), chooseFile(page, id, tap)]);
  return { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) };
}

let failed = false;
async function check(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${name}\n  ${e.stack ?? e}`);
  }
}

try {
  for (const [width, tap] of [[1280, false], [375, true]]) {
    await check(`Save writes a package the judge passes; Save as plain JSON is its history byte for byte; saving again changes no byte (${browserName}, ${width} px${tap ? ", taps" : ""})`, async () => {
      const page = await fresh(width, tap);
      try {
        await typeWidth(page, "50", tap);
        await volume(page, "30,000 mm³"); // 50 · 30 · 20
        const first = await saveBy(page, "file-save", tap);
        assert.equal(first.name, "Untitled.spindle");
        const pkg = first.bytes;
        assert.ok(isPackage(pkg), "starts PK\\x03\\x04");
        assert.equal(pkg.toString("latin1", 30, 38), "mimetype");
        assert.equal(pkg.toString("latin1", 38, 77), "application/vnd.spindlelabs.project+zip");
        // The history straight after the manifest, then the solid cache and the mesh cache of the box drawn (.spindle plan PR 5, 5c).
        assert.deepEqual(packageEntries(pkg).map((e) => e.name), ["mimetype", "manifest.json", "project.json", "brep.json", "mesh.json", "mesh.bin"]);
        const manifest = manifestOf(pkg);
        assert.equal(manifest.generator.name, "SpindleLabs");
        assert.match(manifest.document.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, "a new design's id is a fresh random UUID");
        assert.equal(manifest.document.licence, "none");
        assert.equal(manifest.document.title, "Untitled");
        assert.equal(manifest.document.created, manifest.document.modified);
        assert.equal(await page.textContent("#file-status"), "");

        // Save as plain JSON: the very bytes of the package's history part, named after the design's file.
        const plain = await saveBy(page, "file-save-plain", tap);
        assert.equal(plain.name, "Untitled.spindlelabs.json");
        assert.equal(plain.bytes[0], 0x7b); // "{": a plain file
        assert.ok(plain.bytes.equals(historyBytes(pkg)), "plain export and the package's history are byte-identical");
        assert.equal(JSON.parse(plain.bytes.toString("utf8")).workspaces.design.timeline.features[0].intent.parameters.width, 50);
        judged(pkg, plain.bytes, `first-${width}`);
        // The cache: one body (the box), its six faces by name, twelve triangles, stamped with this history and kernel.
        const cache = (await readProjectFile(new Uint8Array(pkg))).mesh;
        assert.equal(cache.source.historySha256, sha(plain.bytes));
        assert.equal(`kernel v${cache.source.kernel}`, await page.textContent("#version"));
        assert.deepEqual(cache.bodies.map((b) => [b.id, b.number, b.faces.length, b.triangleFaces.length]), [["body:feature-1", 1, 6, 12]]);
        assert.deepEqual([cache.bodies[0].min, cache.bodies[0].max], [[0, 0, 0], [50, 30, 20]]);
        // The solid cache: the same box, its 8 corners exactly every (x, y, z) of {0, 50} × {0, 30} × {0, 20}, each face named.
        const solid = (await readProjectFile(new Uint8Array(pkg))).brep;
        assert.deepEqual(solid.source, cache.source);
        const [box] = JSON.parse(solid.text).bodies;
        assert.deepEqual([box.id, box.number, box.faces.length, box.edges.length], ["body:feature-1", 1, 6, 12]);
        assert.deepEqual(box.vertices.map((v) => v.join(",")).sort(), ["0,0,0", "0,0,20", "0,30,0", "0,30,20", "50,0,0", "50,0,20", "50,30,0", "50,30,20"]);
        assert.ok(box.faces.every((f) => f.name.startsWith("face:feature-1/")));

        // Saved again unchanged: the same document, the same bytes.
        const again = await saveBy(page, "file-save", tap);
        assert.ok(again.bytes.equals(pkg), "an unchanged design saves to the same bytes");

        // A change: the same document id and created time, a new revision; modified not before created.
        await typeWidth(page, "60", tap);
        await volume(page, "36,000 mm³");
        const changed = await saveBy(page, "file-save", tap);
        const m2 = manifestOf(changed.bytes);
        assert.equal(m2.document.id, manifest.document.id);
        assert.equal(m2.document.created, manifest.document.created);
        assert.notEqual(m2.document.revision, manifest.document.revision);
        assert.ok(m2.document.modified >= m2.document.created);
        judged(changed.bytes, historyBytes(changed.bytes), `changed-${width}`);

        // The first file opened in a fresh tab and saved: byte for byte the first file.
        const other = await fresh(width, tap);
        try {
          const compared = other.waitForEvent("console", (m) => /mesh cache/.test(m.text()));
          const solidCompared = other.waitForEvent("console", (m) => /solid cache/.test(m.text()));
          await open(other, "Untitled.spindle", pkg);
          await volume(other, "30,000 mm³");
          // Its caches are compared with the rebuild once drawn: the same kernel built the same numbers, to the bit.
          assert.match((await compared).text(), /^The opened file's mesh cache \(this kernel \(v[^)]+\)\) is exactly the rebuild\.$/);
          assert.match((await solidCompared).text(), /^The opened file's solid cache \(this kernel \(v[^)]+\)\) is exactly the rebuild\.$/);
          const resaved = await saveBy(other, "file-save", tap);
          assert.ok(resaved.bytes.equals(pkg), "opened and saved in a fresh tab, the package is the same bytes");
          // The plain export opens too, under every old ending, as the same design.
          for (const ending of [".spindlelabs.json", ".panosolid.json", ".fission.json", ".json"]) {
            await typeWidth(other, "40", tap);
            await volume(other, "24,000 mm³");
            await open(other, `Old${ending}`, plain.bytes);
            await volume(other, "30,000 mm³");
          }
        } finally {
          await other.context().close();
        }
      } finally {
        await page.context().close();
      }
    });
  }

  await check(`an opened package's licence and author are carried into its save, changed or not (${browserName})`, async () => {
    const page = await fresh(1280, false);
    try {
      await page.fill("#width", "50");
      await volume(page, "30,000 mm³");
      const plain = (await saveBy(page, "file-save-plain", false)).bytes;
      const shared = pythonPackage(plain, "--licence", "CC-BY-4.0", "--author", "Ben P");
      const sharedManifest = manifestOf(shared);
      await page.fill("#width", "40");
      await volume(page, "24,000 mm³");
      // Opened under the design's own name ("Untitled"), so opening renames nothing and the design is unchanged.
      await open(page, "Untitled.spindle", shared);
      await volume(page, "30,000 mm³");
      const saved = await saveBy(page, "file-save", false);
      assert.equal(saved.name, "Untitled.spindle");
      const m = manifestOf(saved.bytes);
      assert.deepEqual(m.document, sharedManifest.document, "id, revision, times, licence and author all as read");
      assert.ok(historyBytes(saved.bytes).equals(plain));
      await page.fill("#width", "70");
      await volume(page, "42,000 mm³");
      const changed = manifestOf((await saveBy(page, "file-save", false)).bytes);
      assert.equal(changed.document.id, sharedManifest.document.id);
      assert.equal(changed.document.licence, "CC-BY-4.0");
      assert.deepEqual(changed.document.author, { displayName: "Ben P" });
      assert.notEqual(changed.document.revision, sharedManifest.document.revision);
    } finally {
      await page.context().close();
    }
  });

  await check(`same bytes as Node: one fixed package saved unchanged in ${browserName} matches Node's writer part for part`, async () => {
    const page = await fresh(1280, false);
    try {
      // A fixed package: the app's own plain box, wrapped by the Python judge (fixed id and created time).
      await page.fill("#width", "50");
      await volume(page, "30,000 mm³");
      const plain = (await saveBy(page, "file-save-plain", false)).bytes;
      const input = pythonPackage(plain);
      await open(page, "Untitled.spindle", input);
      await volume(page, "30,000 mm³");
      const saved = (await saveBy(page, "file-save", false)).bytes;
      const opened = await readProjectFile(new Uint8Array(input));
      // Node writes the same mesh cache from the bodies the browser drew (read back from its file: 32-bit floats re-written exactly).
      const drawn = (await readProjectFile(new Uint8Array(saved))).mesh;
      // And the same solid cache text (the kernel's: Node hands on the text the browser's kernel wrote).
      const solid = (await readProjectFile(new Uint8Array(saved))).brep;
      const brep = { kernel: solid.source.kernel, write: async () => ({ text: solid.text }) };
      const expected = Buffer.from((await writeProjectFile(plain.toString("utf8"), opened.carry, { now: "2000-01-01T00:00:00Z", generator: manifestOf(saved).generator, newId: () => "unused", mesh: { kernel: drawn.source.kernel, bodies: drawn.bodies }, brep })).bytes);
      const parts = (b) => packageEntries(b).map((e) => [e.name, sha(e.data)]);
      assert.deepEqual(parts(saved), parts(expected), "every unpacked part identical to Node's");
      const same = saved.equals(expected);
      console.log(`  ${browserName}: package ${sha(saved)} (${saved.length} bytes); Node ${sha(expected)} (${expected.length} bytes): ${same ? "SAME BYTES" : "DEFLATE DIFFERS (allowed: identical bytes are promised per compressor)"}`);
      if (browserName === "chromium") assert.ok(same, "Chromium and Node both use zlib: the same bytes");
    } finally {
      await page.context().close();
    }
  });

  await check(`cache loses: a cache quietly moved (its hashes all right) is logged as differing and the rebuild shows; a stale one is dropped (${browserName})`, async () => {
    const page = await fresh(1280, false);
    try {
      await page.fill("#width", "50");
      await volume(page, "30,000 mm³");
      const saved = (await saveBy(page, "file-save", false)).bytes;
      const read = await readPackage(new Uint8Array(saved));
      // One corner of the box moved 1 mm along x inside mesh.bin; the manifest's size and SHA-256 written to match.
      const bin = new Uint8Array(read.parts.get("mesh.bin"));
      const view = new DataView(bin.buffer);
      const x0 = view.getFloat32(0, true);
      view.setFloat32(0, x0 + 1, true);
      const parts = new Map(read.parts);
      parts.set("mesh.bin", bin);
      // And in brep.json the first vertex's x made the next double up (one unit in the last place), every other byte the kernel's.
      const brepText = new TextDecoder().decode(read.parts.get("brep.json"));
      const brepJson = JSON.parse(brepText);
      const bx = brepJson.bodies[0].vertices[0][0];
      const bits = new BigUint64Array(new Float64Array([bx]).buffer);
      bits[0] += 1n;
      const bxMoved = new Float64Array(bits.buffer)[0];
      const at = brepText.indexOf('"vertices": [');
      const head = brepText.slice(0, at);
      const tail = brepText.slice(at).replace(new RegExp(`(\\[\\s*)${bx},`), `$1${bxMoved},`);
      assert.notEqual(head + tail, brepText);
      parts.set("brep.json", new TextEncoder().encode(head + tail));
      const moved = Buffer.from(await writePackage({ manifest: read.manifest, parts }));
      assert.deepEqual((await readProjectFile(new Uint8Array(moved))).dropped, [], "a reader can't tell from the file");
      await page.fill("#width", "40");
      await volume(page, "24,000 mm³");
      const warned = page.waitForEvent("console", (m) => /mesh cache/.test(m.text()));
      const solidWarned = page.waitForEvent("console", (m) => /solid cache/.test(m.text()));
      await open(page, "Untitled.spindle", moved);
      await volume(page, "30,000 mm³"); // the rebuild: the history's 50 × 30 × 20 box
      const solidMessage = await solidWarned;
      assert.equal(solidMessage.type(), "warning");
      assert.ok(solidMessage.text().endsWith(`differs from the rebuild, which is what shows: body:feature-1.vertices[0][0] is ${bxMoved} in the cache, ${bx} in the rebuild (${bxMoved - bx} apart).`), solidMessage.text());
      const message = await warned;
      assert.equal(message.type(), "warning");
      assert.ok(message.text().endsWith(`differs from the rebuild, which is what shows: body:feature-1 positions[0] is ${x0 + 1} in the cache, ${x0} in the rebuild (moved 1 mm).`), message.text());
      // Saved again: the cache is the rebuild's, not the file's.
      const resaved = await readProjectFile(new Uint8Array((await saveBy(page, "file-save", false)).bytes));
      assert.equal(resaved.mesh.bodies[0].positions[0], x0);
      assert.equal(JSON.parse(resaved.brep.text).bodies[0].vertices[0][0], bx);
      // A stale cache (made from another history) is dropped on reading, and the design opens all the same.
      const stale = structuredClone(read.manifest);
      stale.parts.find((p) => p.role === "mesh").source.historySha256 = "0".repeat(64);
      stale.parts.find((p) => p.role === "brep").source.historySha256 = "0".repeat(64);
      const staleJson = JSON.parse(new TextDecoder().decode(read.parts.get("mesh.json")));
      staleJson.source.historySha256 = "0".repeat(64);
      const staleParts = new Map(read.parts);
      staleParts.set("mesh.json", new TextEncoder().encode(JSON.stringify(staleJson)));
      staleParts.set("brep.json", new TextEncoder().encode(brepText.replace(read.manifest.parts.find((p) => p.role === "brep").source.historySha256, "0".repeat(64))));
      const staleRead = await readProjectFile(new Uint8Array(await writePackage({ manifest: stale, parts: staleParts })));
      assert.deepEqual([staleRead.mesh, staleRead.brep], [null, null], "both stale caches are dropped on reading");
      await page.fill("#width", "40");
      await volume(page, "24,000 mm³");
      await open(page, "Untitled.spindle", Buffer.from(await writePackage({ manifest: stale, parts: staleParts })));
      await volume(page, "30,000 mm³");
    } finally {
      await page.context().close();
    }
  });

  await check("no page errors", async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
if (failed) process.exit(1);
console.log("save checks passed");
