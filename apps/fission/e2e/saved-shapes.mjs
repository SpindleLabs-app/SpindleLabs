// Browser check of the saved shapes (.spindle plan PR 5a2): an opened package's mesh cache is drawn at once, grey and
// see-through with a note, while the design is rebuilt from its history (here a kernel held back 300 ms a request, so
// the rebuild takes seconds), framed as the rebuild will be (the camera doesn't move when it lands), never hovered or
// picked; the rebuild then takes its place and the note goes. A cache made by another kernel build is shown and
// rebuilt the same way; a stale cache is never shown; a cache whose design draws no body at all (an empty design)
// still goes once the design is on screen. 1280 px with the mouse and 375 px with taps; pictures of both moments go to
// SHOTS when it is set. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { preview } from "vite";
import { readProjectFile, writeProjectFile } from "../../../packages/core/src/index.ts";
import { launch, browserName } from "./browser.mjs";
import { pinProperties } from "./properties.mjs";
import { chooseFile, closePanels, openPanel, startWithBox } from "./start.mjs";
import { readFileSync } from "node:fs";

const SHOTS = process.env.SHOTS ?? "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const server = await preview({ preview: { port: 4431, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4431/?test-hooks";
const browser = await launch();
const errors = [];

/** A fresh page whose kernel requests are each held back `window.kernelDelay` ms once it is set. */
async function fresh(width, tap, box = true) {
  const context = await browser.newContext({ viewport: { width, height: tap ? 812 : 800 }, hasTouch: tap, acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(() => {
    indexedDB.deleteDatabase("fission");
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...rest) {
      const wait = window.kernelDelay ?? 0;
      if (wait > 0 && message?.op !== undefined) return void setTimeout(() => send.call(this, message, ...rest), wait);
      return send.call(this, message, ...rest);
    };
    // Every value data-saved-shapes takes on the view, in order ("gone" when it is taken off), for "never shown".
    window.savedSeen = [];
    new MutationObserver(() => {
      const v = document.querySelector("#viewport")?.dataset.savedShapes ?? "gone";
      if (window.savedSeen.at(-1) !== v) window.savedSeen.push(v);
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-saved-shapes"] });
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(url);
  if (box) await startWithBox(page, tap);
  else await page.locator("#start-hint").waitFor();
  if (!tap) await pinProperties(page);
  return page;
}
const volume = (page, text) => page.waitForFunction((t) => document.querySelector("#volume")?.textContent === t, text, { timeout: 60000 });
const open = (page, name, buffer) => page.setInputFiles("#open-file", { name, mimeType: "application/octet-stream", buffer });
async function saveBy(page, id, tap) {
  if (tap) await closePanels(page, true);
  const [download] = await Promise.all([page.waitForEvent("download"), chooseFile(page, id, tap)]);
  return readFileSync(await download.path());
}
async function typeWidth(page, mm, tap) {
  if (tap) await openPanel(page, "properties", true);
  await page.fill("#width", mm);
  if (tap) await closePanels(page, true);
}
const view = (page) => page.evaluate(() => {
  const v = document.querySelector("#viewport");
  return { saved: v.dataset.savedShapes ?? null, rebuilding: v.dataset.rebuilding ?? null, note: [...v.querySelectorAll(".saved-shapes-note")].map((n) => n.textContent), skeleton: v.querySelectorAll(":scope > .skeleton:not(.skeleton-leaving)").length };
});
/** The middle of the view, in page pixels. */
async function middle(page) {
  const box = await page.locator("#viewport canvas").first().boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
/** The face the view says is under the mouse at its middle, after a frame has been drawn there. */
async function hoverAtMiddle(page) {
  const m = await middle(page);
  await page.mouse.move(m.x - 3, m.y);
  await page.mouse.move(m.x, m.y);
  await page.waitForTimeout(400); // a quiet view draws within POKE_MS of input
  return page.evaluate(() => document.querySelector("#viewport").dataset.hover ?? "");
}
const close = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 1e-6 * Math.max(1, Math.abs(x)));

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
    await check(`the saved shapes show at once while the design rebuilds, framed as the rebuild; the rebuild replaces them (${browserName}, ${width} px${tap ? ", taps" : ""})`, async () => {
      const page = await fresh(width, tap);
      try {
        await typeWidth(page, "50", tap);
        await volume(page, "30,000 mm³");
        const pkg = await saveBy(page, "file-save", tap);
        await typeWidth(page, "40", tap);
        await volume(page, "24,000 mm³");
        // Turned away from where the opened box will be framed, so a framing that didn't happen would show.
        await page.evaluate(() => window.fissionTest.restoreCamera({ position: [400, -50, 30], target: [100, 100, 0], up: [0, 0, 1] }));
        assert.deepEqual((await view(page)).saved, null);

        await page.evaluate(() => (window.kernelDelay = 600));
        await open(page, "Untitled.spindle", pkg);
        await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.savedShapes !== undefined, null, { timeout: 5000 });
        const during = await view(page);
        assert.equal(during.saved, "1 12", "one body, twelve triangles");
        assert.equal(during.rebuilding, "true", "shown while the rebuild runs");
        assert.deepEqual(during.note, ["Showing the saved shapes while the design rebuilds…"]);
        assert.equal(during.skeleton, 0, "the shapes take the loading picture's place");
        assert.notEqual(await page.textContent("#volume"), "30,000 mm³", "the rebuild hasn't landed");
        // Framed round the saved 50 × 30 × 20 box: the camera aims at its middle (25, 15, 10), not where it was turned.
        const shownCamera = await page.evaluate(() => window.fissionTest.camera());
        assert.ok(close(shownCamera.target, [25, 15, 10]), `framed on the saved box: ${JSON.stringify(shownCamera)}`);
        if (SHOTS) await page.screenshot({ path: join(SHOTS, `saved-shapes-${width}.png`) });
        if (!tap) assert.equal(await hoverAtMiddle(page), "", "nothing under the mouse is offered while the saved shapes show");
        assert.notEqual((await view(page)).saved, null, "still showing after the hover (else the hover proved nothing)");

        await page.evaluate(() => (window.kernelDelay = 0));
        await volume(page, "30,000 mm³");
        await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.savedShapes === undefined && !document.querySelector(".saved-shapes-note"));
        const camera = await page.evaluate(() => window.fissionTest.camera());
        assert.ok(close(camera.position, shownCamera.position) && close(camera.target, shownCamera.target), `the picture didn't jump when the rebuild landed: ${JSON.stringify(camera)} vs ${JSON.stringify(shownCamera)}`);
        if (!tap) {
          const h = await hoverAtMiddle(page);
          assert.match(h, /^(face|edge|corner) \d+$/, `the rebuild is offered under the mouse: "${h}"`);
        }
        assert.deepEqual(await page.evaluate(() => window.savedSeen), ["1 12", "gone"]);
        if (SHOTS) await page.screenshot({ path: join(SHOTS, `rebuilt-${width}.png`) });
      } finally {
        await page.context().close();
      }
    });
  }

  await check(`another kernel build's cache is shown, then rebuilt; a stale cache is never shown; one whose design draws no body still goes (${browserName})`, async () => {
    const page = await fresh(1280, false);
    try {
      await page.fill("#width", "50");
      await volume(page, "30,000 mm³");
      const pkg = await saveBy(page, "file-save", false);
      const plain = (await saveBy(page, "file-save-plain", false)).toString("utf8");
      const read = await readProjectFile(new Uint8Array(pkg));
      const options = (kernel, bodies = read.mesh.bodies) => ({ now: "2026-12-16T00:00:00Z", generator: { name: "SpindleLabs", version: "test" }, newId: () => "00000000-0000-4000-8000-000000000000", mesh: { kernel, bodies } });
      const run = async (bytes, expectVolume, shows) => {
        await page.fill("#width", "40");
        await volume(page, "24,000 mm³");
        await page.evaluate(() => ((window.savedSeen = []), (window.kernelDelay = 300)));
        await open(page, "Untitled.spindle", Buffer.from(bytes));
        // Shown: seen while the rebuild runs. Never shown: the rebuild runs to its end with nothing seen.
        if (shows) await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.savedShapes !== undefined, null, { timeout: 5000 });
        else await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.rebuilding === "true", null, { timeout: 5000 });
        const during = await view(page);
        await page.evaluate(() => (window.kernelDelay = 0));
        if (expectVolume !== null) await volume(page, expectVolume);
        await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.rebuilding === "false" && !document.querySelector(".saved-shapes-note"), null, { timeout: 60000 });
        return { during, seen: await page.evaluate(() => window.savedSeen) };
      };

      // Made by another kernel build: shown all the same, then the rebuild by this one takes its place.
      const other = await run((await writeProjectFile(plain, null, options("0.0.1"))).bytes, "30,000 mm³", true);
      assert.equal(other.during.saved, "1 12");
      assert.deepEqual(other.seen, ["1 12", "gone"]);

      // Stale: a cache for another history is dropped by the reader, so nothing is ever shown.
      const stale = await writeProjectFile(plain.replace('"width": 50', '"width": 45'), null, options("0.0.1"));
      const staleRead = await readProjectFile(stale.bytes);
      assert.notEqual(staleRead.mesh, null, "a cache of the 45 mm box");
      const { readPackage, writePackage } = await import("../../../packages/open-format/src/index.ts");
      const staleRaw = await readPackage(stale.bytes);
      const parts = staleRaw.parts;
      const fresh50 = await readPackage((await writeProjectFile(plain, null, options("0.0.1"))).bytes);
      const swapped = new Map(fresh50.parts);
      swapped.set("mesh.json", parts.get("mesh.json")); // stamped with the 45 mm history's SHA-256
      const manifest = structuredClone(fresh50.manifest);
      manifest.parts.find((p) => p.role === "mesh").source = staleRaw.manifest.parts.find((p) => p.role === "mesh").source;
      const staleBytes = await writePackage({ manifest, parts: swapped });
      assert.equal((await readProjectFile(staleBytes)).mesh, null, "the reader drops it");
      const staleRun = await run(staleBytes, "30,000 mm³", false);
      assert.equal(staleRun.during.saved, null);
      assert.deepEqual(staleRun.seen, [], "never shown");

      // An empty design carrying a box's cache (made by hand): the rebuild draws no body, and the shapes still go.
      const emptyPage = await fresh(1280, false, false);
      try {
        const empty = (await saveBy(emptyPage, "file-save-plain", false)).toString("utf8");
        const emptyPkg = (await writeProjectFile(empty, null, options("0.0.1"))).bytes;
        await emptyPage.evaluate(() => (window.savedSeen = []));
        await open(emptyPage, "Empty.spindle", Buffer.from(emptyPkg));
        await emptyPage.waitForFunction(() => window.savedSeen.at(-1) === "gone" && !document.querySelector(".saved-shapes-note"), null, { timeout: 60000 });
        assert.equal((await view(emptyPage)).saved, null);
      } finally {
        await emptyPage.context().close();
      }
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
console.log("saved shapes checks passed");
