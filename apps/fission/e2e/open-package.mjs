// Browser check of opening .spindle packages (.spindle plan PR 3): a zip package, written by the Python judge
// (packages/testing/judge/package_judge.py, zipfile and deflate) or by the open format's own writer, opens through
// File > Open and by a drop as the plain file it holds does; its caches are ignored; what a plain save leaves out (a
// licence, a picture) is said in the top bar; a damaged package is refused naming its error code, with the design on
// screen kept; a plain file still opens. Saving packages is save-package.mjs. 1280 px with the mouse and 375 px with taps;
// in e2e:engines too, so Firefox and WebKit unpack DEFLATE with their own DecompressionStream.
// Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preview } from "vite";
import { assembleZip, crc32, plainToPackage, readPackage, writePackage } from "../../../packages/open-format/src/index.ts";
import { launch } from "./browser.mjs";
import { historyBytes, isPackage, manifestOf } from "./saved-project.mjs";
import { pinProperties } from "./properties.mjs";
import { chooseFile, closePanels, openPanel, startWithBox } from "./start.mjs";
import { REPEAT_MS } from "../../../packages/ui/src/press-guard.ts";

const JUDGE = new URL("../../../packages/testing/judge/package_judge.py", import.meta.url).pathname;
const tmp = mkdtempSync(join(tmpdir(), "open-package-"));
/** The Python judge writes a package of `plain` (zipfile, deflated, or stored by hand with `options`). */
function pythonPackage(plain, mode = "write-zipfile", ...options) {
  const input = join(tmp, "plain.json");
  const out = join(tmp, "out.spindle");
  writeFileSync(input, plain);
  const run = spawnSync("python3", ["-I", JUDGE, mode, input, out, ...options], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return readFileSync(out);
}

const server = await preview({ preview: { port: 4421, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4421/";
const browser = await launch();
const errors = [];

async function fresh(width, tap) {
  const context = await browser.newContext({ viewport: { width, height: tap ? 812 : 800 }, hasTouch: tap, acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  // For pageState: the clicks the page heard and the downloads it started, so a Save that gives no file says whether
  // the press reached Save and whether the app then started a download the browser didn't deliver.
  await page.addInitScript(() => {
    const trace = (window.__saveTrace = []);
    const at = () => Math.round(performance.now());
    document.addEventListener("click", (e) => trace.push(`${at()} click ${e.target?.closest?.("[id]")?.id ?? e.target?.tagName?.toLowerCase()}`), true);
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) trace.push(`${at()} download ${this.download}`);
      return click.call(this);
    };
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(url);
  await startWithBox(page, tap); // the 40 × 30 × 20 box, inserted
  if (!tap) await pinProperties(page);
  return page;
}
/** Types a width in Design's panel (at phone width its Properties sheet opened first: it closes when a file opens). */
async function typeWidth(page, mm, tap) {
  if (tap) await openPanel(page, "properties", true);
  await page.fill("#width", mm);
}
const volume = (page, text) => page.waitForFunction((t) => document.querySelector("#volume")?.textContent === t, text);
const status = (page) => page.textContent("#file-status");
const waitStatus = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector("#file-status").textContent), re.source);
const open = (page, name, buffer) => page.setInputFiles("#open-file", { name, mimeType: "application/octet-stream", buffer });
async function save(page, tap = false) {
  if (tap) await closePanels(page, true); // the Properties sheet covers the bar at phone width
  // Save pressed again within REPEAT_MS is taken as the same press (a double-click is one save, press-guard.ts), so a
  // second Save comes only after that, as a person's would. Firefox and WebKit open the package fast enough that it
  // came 395 ms after the first, and no file came (CI, 17 Dec: the trace heard both presses and one download).
  const since = performance.now() - (lastSave.get(page) ?? -Infinity);
  if (!tap && since < REPEAT_MS + 100) await page.waitForTimeout(REPEAT_MS + 100 - since);
  const waiting = page.waitForEvent("download", { timeout: SAVE_WAIT_MS });
  const pressed = tap ? chooseFile(page, "file-save", true) : page.click("#save", { timeout: SAVE_WAIT_MS });
  // Timed from once the click is done (the page has heard it by then), not from before it: Playwright's own checks
  // before a click take a while, so timing from before it left only 451 ms between the presses.
  void pressed.then(() => lastSave.set(page, performance.now()), () => {});
  try {
    const [download] = await Promise.all([waiting, pressed]);
    return readFileSync(await download.path());
  } catch (e) {
    // No file came (merge queue 17 Dec, 1280 px, the Save right after opening a package; never seen locally): say what
    // the page was showing, so the next time names the cause rather than only the wait.
    pressed.catch(() => {}); // its own failure, if any, is in what's said below
    throw new Error(`${e.message}\n  the page then: ${JSON.stringify(await pageState(page))}`, { cause: e });
  }
}
const SAVE_WAIT_MS = 30_000;
/** When each page's Save was last pressed (by this script's clock). */
const lastSave = new WeakMap();
/** What was over Save, the marks and words, and a picture in e2e/screenshots (CI keeps it when a check fails). */
async function pageState(page) {
  const state = await page
    .evaluate(() => {
      const save = document.querySelector("#save");
      const box = save?.getBoundingClientRect();
      const top = box ? document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) : null;
      const said = (sel) => document.querySelector(sel)?.textContent?.trim() ?? null;
      return {
        save: box ? { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height), disabled: save.disabled, hidden: save.closest("[hidden]") !== null } : "missing",
        onTop: top === null ? null : top === save || save.contains(top) ? "save" : `${top.tagName.toLowerCase()}#${top.id}.${[...top.classList].join(".")}`,
        status: said("#file-status"),
        mark: said("#save-status"),
        volume: said("#volume"),
        dialogs: [...document.querySelectorAll("dialog[open], [role=dialog]:not([hidden])")].map((d) => d.id || d.className),
        heard: (window.__saveTrace ?? []).slice(-8),
        now: Math.round(performance.now()),
      };
    })
    .catch((e) => ({ unreadable: String(e) }));
  const shots = new URL("screenshots/", import.meta.url).pathname;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}open-package.save-missing.png` }).catch(() => {});
  return state;
}
const designOf = (bytes) => JSON.stringify(JSON.parse(historyBytes(bytes).toString("utf8")).workspaces.design);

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
    await check(`a package opens as the plain file it holds, by Open and by a drop; a damaged one is refused with its code (${width} px${tap ? ", taps" : ""})`, async () => {
      const page = await fresh(width, tap);
      try {
        await typeWidth(page, "50", tap);
        await volume(page, "30,000 mm³"); // 50 · 30 · 20
        const saved = await save(page, tap);
        assert.ok(isPackage(saved), "Save writes a package (save-package.mjs)");
        const plain = historyBytes(saved);
        assert.equal(plain[0], 0x7b); // "{"
        await typeWidth(page, "40", tap);
        await volume(page, "24,000 mm³");

        // Python's package (zipfile, DEFLATE): opened, it is the 50 mm box again, and nothing is said.
        await open(page, "box.spindle", pythonPackage(plain));
        await volume(page, "30,000 mm³");
        assert.equal(await status(page), "");
        // Saved again it is a package holding the same design.
        const again = await save(page, tap);
        assert.ok(isPackage(again));
        assert.equal(designOf(again), designOf(plain));

        // A damaged package (one bit of the history flipped, its CRC-32 left as it was) is refused, and the design stays.
        await typeWidth(page, "40", tap);
        await volume(page, "24,000 mm³");
        const stored = pythonPackage(plain, "write-struct");
        const history = stored.indexOf(Buffer.from('"formatVersion"'));
        assert.ok(history > 0);
        const damaged = Buffer.from(stored);
        damaged[history + 2] ^= 0x01;
        await open(page, "damaged.spindle", damaged);
        await waitStatus(page, /^Couldn't open “damaged\.spindle”: can't open this package: a part's checksum doesn't match, so it is damaged \(error code crc-mismatch\)$/);
        assert.equal(await page.textContent("#volume"), "24,000 mm³");

        // A zip that isn't ours, named like a project, is refused naming why.
        const model = Buffer.from("<model/>");
        const other = Buffer.from(assembleZip([{ name: "3D/3dmodel.model", method: 0, crc: crc32(model), uncompressedSize: model.length, data: model }]));
        await open(page, "other.spindle", other);
        await waitStatus(page, /^Couldn't open “other\.spindle”: can't open this package: it is a zip file, but not a SpindleLabs package \(error code mimetype-not-first\)$/).catch(async (e) => assert.fail(`${e.message}: "${await status(page)}"`));
        assert.equal(await page.textContent("#volume"), "24,000 mm³");

        // The open format's own package, dropped on the app, named .zip: the first bytes decide, not the name.
        const ours = Buffer.from(await plainToPackage(new Uint8Array(plain)));
        const dropped = await page.evaluate(
          ([bytes]) => {
            const dt = new DataTransfer();
            dt.items.add(new File([new Uint8Array(bytes)], "box.zip"));
            const el = document.querySelector("#workspace");
            el.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
            const d = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt });
            el.dispatchEvent(d);
            return d.defaultPrevented;
          },
          [[...ours]],
        );
        assert.ok(dropped, "the drop was taken");
        await volume(page, "30,000 mm³");
        assert.equal(await status(page), "");
      } finally {
        await page.context().close();
      }
    });
  }

  for (const [width, tap] of [[1280, false], [375, true]]) {
    await check(`a package's parts and details this app doesn't know are asked about: kept by a save, or left out of it (${width} px${tap ? ", taps" : ""})`, async () => {
      const page = await fresh(width, tap);
      try {
        const read = await readPackage(await plainToPackage(new Uint8Array(historyBytes(await save(page, tap)))));
        read.manifest.document.colour = "red";
        read.manifest.parts.push({ path: "extra.bin", role: "com-example", mediaType: "application/octet-stream", size: 0, sha256: "" });
        const theirs = Buffer.from(await writePackage({ manifest: read.manifest, parts: new Map([...read.parts, ["extra.bin", new Uint8Array([1])]]) }));
        const question = "This file also holds a part SpindleLabs doesn't know (extra.bin) and a detail SpindleLabs doesn't know (document.colour). Save keeps such things, so they go to whoever you give the file to. Leave them out?";
        const holds = (bytes) => [manifestOf(bytes).document.colour, manifestOf(bytes).parts.some((p) => p.path === "extra.bin")];
        const press = (id) => (tap ? page.tap(id) : page.click(id));
        for (const [button, left] of [["#app-update-other", ["red", true]], ["#app-update-reload", [undefined, false]]]) {
          await open(page, "theirs.spindle", theirs);
          await page.waitForSelector("#app-update[data-kind=unknown-parts]");
          assert.equal(await page.textContent("#app-update span"), question);
          // Whole on the screen, both buttons with it.
          const box = await page.locator("#app-update").boundingBox();
          assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= (tap ? 812 : 800), JSON.stringify(box));
          if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/unknown-parts-${width}.png` });
          await press(button);
          await page.waitForSelector("#app-update", { state: "detached" });
          assert.deepEqual(holds(await save(page, tap)), left);
        }
        // Unanswered, the question goes when another file opens.
        await open(page, "theirs.spindle", theirs);
        await page.waitForSelector("#app-update[data-kind=unknown-parts]");
        await open(page, "plain.spindle", Buffer.from(historyBytes(theirs)));
        await page.waitForSelector("#app-update", { state: "detached" });
      } finally {
        await page.context().close();
      }
    });
  }

  await check("a package with a stale cache, a picture and a licence opens from its history, and says what only Save keeps", async () => {
    const page = await fresh(1280, false);
    try {
      await page.fill("#width", "50");
      await volume(page, "30,000 mm³");
      const plain = historyBytes(await save(page));
      await page.fill("#width", "40");
      await volume(page, "24,000 mm³");
      // A brep cache made from another history: its square face would be wrong for this box, and it is ignored.
      const stale = join(tmp, "stale.json");
      writeFileSync(stale, JSON.stringify({ version: 1, source: { historySha256: "0".repeat(64), kernel: "0.1" }, bodies: [] }));
      const picture = join(tmp, "thumb.png");
      writeFileSync(picture, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]));
      await open(page, "shared.spindle", pythonPackage(plain, "write-struct", "--stale-brep", stale, "--thumbnail", picture, "--licence", "CC-BY-4.0"));
      await volume(page, "30,000 mm³");
      await waitStatus(page, /^This package also holds its licence \(CC-BY-4\.0\) and its picture \(until the design changes\)\. Save keeps them in the file, but the copy this browser keeps holds the design only, so save before you reload or close this tab, or a later save leaves them out\.$/);
      // A plain file still opens, and under an old name too.
      await open(page, "box.fission.json", plain);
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
console.log("package checks passed");
